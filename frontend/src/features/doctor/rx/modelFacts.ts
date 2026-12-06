/**
 * Facts about HealthNexus-Med shown to doctors. Every number comes from the evaluation in
 * docs/ML-RESULTS.md (157 hand-written test lines the model never saw in training);
 * update both together.
 */
export const MODEL_FACTS = {
  name: 'HealthNexus-Med',
  base: 'Qwen3-1.7B',
  /** Share of fields read exactly right, end to end on the served model (§6). */
  fieldAccuracy: 92.1,
  /** Medicines given a wrong generic name: ours, and Gemini on the same lines (§3, §6). */
  wrongGeneric: 0.6,
  geminiWrongGeneric: 4.7,
  testLines: 157,
  /** Brands in the DGDA-based drug list the backend searches. */
  brands: 25_628,
  modelCardUrl: 'https://huggingface.co/Mozahid501/healthnexus-med',
} as const

/** Example lines a doctor can try, in the mixed style real prescriptions use. */
export const EXAMPLE_LINES = [
  'Tab. Napa 500 1+1+1 খাবার পরে ৫ দিন',
  'Cap. Seclo 20 1+0+1 খাবারের আগে ১ মাস',
  'Tab Montair 10 0+0+1 চলবে',
] as const
