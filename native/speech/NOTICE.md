# NoteThis speech runtime notices

This helper incorporates FluidAudio by Fluid Inference and contributors, licensed
under Apache License 2.0. Its license is included in `FluidAudio-LICENSE.txt`.
Source: https://github.com/FluidInference/FluidAudio
Pinned revision: 5ce731476a5e815c42635ea79e58bf37642fcb5c

The following separately downloaded models are used for local inference:

- Parakeet Ultra and Parakeet Redux by Moondream, derived from NVIDIA Parakeet,
  licensed under Creative Commons Attribution 4.0 International (CC-BY-4.0).
  https://huggingface.co/moondream/parakeet-ultra
  https://huggingface.co/moondream/parakeet-redux
  https://creativecommons.org/licenses/by/4.0/
- Core ML conversions by Fluid Inference:
  https://huggingface.co/FluidInference/parakeet-ultra-coreml
  https://huggingface.co/FluidInference/parakeet-redux-coreml
- Nemotron 3 Diarization by NVIDIA, licensed under OpenMDW License 1.1:
  https://huggingface.co/nvidia/Nemotron-3-Diarization
  Core ML conversion: https://huggingface.co/FluidInference/nemotron-3-diarization-coreml

NoteThis does not modify or fine-tune these weights. Core ML conversions change
their execution format and, where documented upstream, weight precision.
