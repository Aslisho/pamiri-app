/**
 * Web Speech API hook for pronouncing Shughni words.
 * Falls back gracefully when speech synthesis is unavailable.
 */
export function useSpeech() {
  const supported = typeof window !== "undefined" && "speechSynthesis" in window;

  const speak = (text: string) => {
    if (!supported || !text.trim()) return;
    // Cancel any current speech
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    // Use Russian or a Slavic language voice as the closest available option
    // since Shughni is not supported natively in any browser
    utterance.lang = "ru-RU";
    utterance.rate = 0.85;
    utterance.pitch = 1;
    window.speechSynthesis.speak(utterance);
  };

  return { speak, supported };
}
