"""CPU-only bridge contract tests; no weights or network needed."""
import importlib.util
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock, patch
import numpy as np

spec = importlib.util.spec_from_file_location("speech_bridge", Path(__file__).parents[1] / "scripts" / "transcribe.py")
bridge = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bridge)


class ProcessorFixture:
    num_samples_first_audio_chunk = 10
    num_samples_per_audio_chunk = 12
    num_mel_frames_per_step = 8

    def audio_chunk_start(self, frame):
        return frame - 2


class BridgeTests(unittest.TestCase):
    def test_short_recording_has_one_first_and_last_chunk(self):
        chunks = list(bridge.audio_chunks(np.arange(3), ProcessorFixture()))
        self.assertEqual(len(chunks), 1)
        self.assertEqual(chunks[0][1:], (True, True))
        np.testing.assert_array_equal(chunks[0][0], [0, 1, 2])

    def test_exact_chunk_ends_without_duplicate_tail(self):
        chunks = list(bridge.audio_chunks(np.arange(18), ProcessorFixture()))
        self.assertEqual([c[1:] for c in chunks], [(True, False), (False, True)])
        np.testing.assert_array_equal(chunks[-1][0], np.arange(6, 18))

    def test_long_recording_preserves_context_and_marks_tail(self):
        chunks = list(bridge.audio_chunks(np.arange(29), ProcessorFixture()))
        self.assertEqual([c[1:] for c in chunks], [(True, False), (False, False), (False, False), (False, True)])
        np.testing.assert_array_equal(chunks[-1][0], np.arange(22, 29))

    def test_split_on_speaker_changes_and_keep_word_timing(self):
        probs = np.zeros((300, 8))
        probs[:100, 0] = 0.9
        probs[100:200, 1] = 0.9
        probs[200:, 0] = 0.9
        transcript = {"segments": [{"text": "One two three", "words": [
            {"word": "One", "start": 0.0, "end": 0.9},
            {"word": "two", "start": 1.0, "end": 1.9},
            {"word": "three", "start": 2.0, "end": 2.9},
        ]}]}
        result = bridge.assign_speakers(transcript, probs, 3.0)
        self.assertEqual([s["speaker"] for s in result["segments"]], ["Speaker 1", "Speaker 2", "Speaker 1"])
        self.assertEqual(result["segments"][1]["words"][0], {"text": "two", "start": 1.0, "end": 1.9})

    def test_unconfident_speech_does_not_invent_speaker(self):
        result = bridge.assign_speakers({"segments": [{"words": [{"word": "Hello", "start": 0, "end": 0.5}]}]}, np.full((100, 8), 0.1), 1)
        self.assertNotIn("speaker", result["segments"][0])

    def test_missing_timestamps_fails_instead_of_fake_karaoke(self):
        with self.assertRaises(ValueError):
            bridge.assign_speakers({"segments": [{"text": "Hello"}]}, np.zeros((100, 8)), 1)

    def test_offline_and_tokens_are_not_inherited(self):
        with tempfile.TemporaryDirectory() as directory, patch.dict(os.environ, {"HF_TOKEN": "secret", "MOONDREAM_API_KEY": "secret"}):
            bridge.configure_cache(directory)
            self.assertEqual(os.environ["HF_HUB_OFFLINE"], "1")
            self.assertEqual(os.environ["TRANSFORMERS_OFFLINE"], "1")
            self.assertNotIn("HF_TOKEN", os.environ)
            self.assertNotIn("MOONDREAM_API_KEY", os.environ)

    def test_no_cuda_uses_cpu(self):
        torch = Mock()
        torch.cuda.is_available.return_value = False
        self.assertEqual(bridge.choose_device(torch), "cpu")
        torch.cuda.is_available.return_value = True
        torch.cuda.get_device_capability.return_value = (8, 0)
        self.assertEqual(bridge.choose_device(torch), "cuda")
        torch.cuda.get_device_capability.return_value = (7, 5)
        self.assertEqual(bridge.choose_device(torch), "cpu")

    def test_decode_is_local_pcm(self):
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / "safe.wav"
            seconds = bridge.decode_audio(Path(__file__).parents[1] / "assets" / "sample-meeting.wav", output)
            self.assertGreater(seconds, 0)
            with bridge.wave.open(str(output)) as wav:
                self.assertEqual(wav.getframerate(), 16000)
                self.assertEqual(wav.getnchannels(), 1)
                self.assertEqual(wav.getsampwidth(), 2)
                self.assertEqual(output.stat().st_size, 44 + wav.getnframes() * 2)


@unittest.skipUnless(importlib.util.find_spec("transformers"), "portable runtime not installed")
class NemotronRuntimeContractTests(unittest.TestCase):
    def test_real_processor_and_model_streaming_shape(self):
        # Random tiny weights exercise the actual installed API, not accuracy.
        from transformers import (
            Nemotron3DiarizationConfig, Nemotron3DiarizationForAudioFrameClassification,
            Nemotron3DiarizationProcessor, NemotronAsrStreamingFeatureExtractor,
        )
        processor = Nemotron3DiarizationProcessor(NemotronAsrStreamingFeatureExtractor(
            feature_size=128, hop_length=160, n_fft=512, win_length=400,
            sampling_rate=16000, return_attention_mask=True,
        ))
        config = Nemotron3DiarizationConfig(
            audio_config={"hidden_size": 32, "intermediate_size": 64,
                          "num_hidden_layers": 1, "num_attention_heads": 4},
            head_config={"hidden_size": 16, "audio_hidden_size": 32},
        )
        model = Nemotron3DiarizationForAudioFrameClassification(config).eval()
        with tempfile.TemporaryDirectory() as directory:
            for seconds in (0.1, 1.04, 3.0, 35.0):
                audio = Path(directory) / "audio.wav"
                with bridge.wave.open(str(audio), "wb") as output:
                    output.setnchannels(1)
                    output.setsampwidth(2)
                    output.setframerate(16000)
                    output.writeframes(np.zeros(int(seconds * 16000), dtype="<i2").tobytes())
                probs = bridge.diarize(audio, processor, model)
                self.assertEqual(probs.shape, (round(seconds * 100), 8))
                self.assertTrue(np.isfinite(probs).all())


@unittest.skipUnless(importlib.util.find_spec("kestrel_kernels"), "portable runtime not installed")
class ReduxCompatibilityTests(unittest.TestCase):
    def test_missing_packed_kernel_uses_equivalent_dense_weights(self):
        import torch
        from kestrel_kernels import ternary
        codes = (torch.arange(16 * 128).reshape(16, 128) % 3 - 1).to(torch.int8)
        scales = torch.full((16, 1), 0.25, dtype=torch.float16)
        weight = ternary.TernaryWeight(ternary.pack_codes(codes), scales, 128)
        original = ternary.resident_form
        with patch.object(ternary, "ternary_gemm_ready", return_value=False):
            with bridge.redux_cpu_compatibility("redux", "cpu") as compatibility:
                self.assertTrue(compatibility)
                weight.materialize(torch.float32)
        self.assertIs(ternary.resident_form, original)
        self.assertEqual(weight.mode, "dense")
        x = torch.arange(3 * 128, dtype=torch.float32).reshape(3, 128) / 1000
        actual = ternary.ternary_linear_torch(x, weight)
        expected = torch.nn.functional.linear(x, codes.float() * 0.25)
        self.assertTrue(torch.allclose(actual, expected, atol=1e-6))

    def test_selector_restores_after_failed_load(self):
        from kestrel_kernels import ternary
        original = ternary.resident_form
        with patch.object(ternary, "ternary_gemm_ready", return_value=False):
            with self.assertRaisesRegex(ValueError, "load failed"):
                with bridge.redux_cpu_compatibility("redux", "cpu"):
                    raise ValueError("load failed")
        self.assertIs(ternary.resident_form, original)

    def test_optimized_cpu_and_other_models_keep_original_selector(self):
        from kestrel_kernels import ternary
        original = ternary.resident_form
        with patch.object(ternary, "ternary_gemm_ready", return_value=True):
            with bridge.redux_cpu_compatibility("redux", "cpu") as compatibility:
                self.assertFalse(compatibility)
                self.assertIs(ternary.resident_form, original)
        for model, device in (("ultra", "cpu"), ("redux", "cuda")):
            with bridge.redux_cpu_compatibility(model, device) as compatibility:
                self.assertFalse(compatibility)
                self.assertIs(ternary.resident_form, original)


if __name__ == "__main__":
    unittest.main()
