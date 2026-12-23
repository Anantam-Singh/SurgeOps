import { useEffect, useRef, useState } from "react";

const recognizer = () => window.SpeechRecognition ?? window.webkitSpeechRecognition;
const PROBLEMS = {
  "not-allowed": "The microphone is off for this site. Allow it in your browser to search by voice.",
  "service-not-allowed": "This browser doesn't allow voice search. Try Chrome, Edge or Safari.",
  "audio-capture": "No microphone was found.",
  network: "Voice search couldn't connect. Check your connection, or type instead.",
  "no-speech": "Nothing was heard. Tap the microphone and say what you need.",
};

// "Show me some milk" -> "milk"
const POLITE = /^(please |can you |i |we )*(show( me)?|search( for)?|find( me)?|want( to buy)?|need|get( me)?|buy|order|add)( some| a| an| the)? /i;

/**
 * The browser's own speech recognition; `supported` is false where there is
 * none (Firefox). `onText(text, isFinal)` is called while the shopper speaks.
 */
export function useVoice(onText) {
  const [listening, setListening] = useState(false);
  const [problem, setProblem] = useState(null);
  const active = useRef(null);
  const report = useRef(onText);
  report.current = onText;
  useEffect(() => () => active.current?.abort(), []);
  useEffect(() => {
    if (!problem) return;
    const timer = setTimeout(() => setProblem(null), 7000);
    return () => clearTimeout(timer);
  }, [problem]);

  function start() {
    if (active.current) return active.current.stop();
    const Recognition = recognizer();
    const r = new Recognition();
    active.current = r;
    r.lang = "en-IN";
    r.interimResults = true;
    r.maxAlternatives = 1;
    r.onresult = ({ results }) => {
      const text = Array.from(results, (x) => x[0].transcript).join(" ").replace(/[.?!।]+\s*$/, "").trim().replace(POLITE, "");
      if (text) report.current(text, results[results.length - 1].isFinal);
    };
    r.onerror = ({ error }) => error !== "aborted" && setProblem(PROBLEMS[error] ?? "Voice search didn't work. Type instead.");
    r.onend = () => {
      active.current = null;
      setListening(false);
    };
    setProblem(null);
    try {
      r.start();
      setListening(true);
    } catch {
      active.current = null;
      setProblem(PROBLEMS["service-not-allowed"]);
    }
  }
  return { supported: Boolean(recognizer()), listening, problem, start, clearProblem: () => setProblem(null) };
}
