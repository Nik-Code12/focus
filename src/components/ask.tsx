import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

export type Question = {
  title: string;
  text?: string;
  input?: { label: string; hint?: string; need?: boolean };
  /** [value, label]; the first one is the main answer, "cancel" closes without an answer. */
  buttons: [string, string][];
};
export type Answer = { choice: string; text: string } | null;
type Ask = (question: Question) => Promise<Answer>;

const AskContext = createContext<Ask | null>(null);

/** A native modal dialog: keeps the focus inside and closes with Escape or a click outside. */
export function Sheet({
  children,
  onClose,
  label,
}: {
  children: ReactNode;
  onClose: () => void;
  label: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="ask"
      aria-label={label}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {children}
    </dialog>
  );
}

function QuestionSheet({
  question: { title, text, input, buttons },
  onAnswer,
}: {
  question: Question;
  onAnswer: (answer: Answer) => void;
}) {
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const box = useRef<HTMLInputElement>(null);
  const pick = (choice: string) => {
    if (choice === "cancel") return onAnswer(null);
    if (input?.need && !value.trim()) {
      setError("Write a few words first.");
      box.current?.focus();
      return;
    }
    onAnswer({ choice, text: value.trim() });
  };
  return (
    <Sheet label={title} onClose={() => onAnswer(null)}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          pick(buttons[0]![0]);
        }}
      >
        <h2>{title}</h2>
        {input && (
          <>
            <label>
              {input.label}
              <input
                ref={box}
                autoFocus
                autoComplete="off"
                maxLength={300}
                placeholder={input.hint}
                value={value}
                onChange={(e) => setValue(e.target.value)}
              />
            </label>
            <p className="err" aria-live="polite">
              {error}
            </p>
          </>
        )}
        {text && <p>{text}</p>}
        <div className="row">
          {buttons.map(([choice, label], i) => (
            <button
              key={choice}
              type="button"
              className={i ? "quiet" : "main"}
              onClick={() => pick(choice)}
            >
              {label}
            </button>
          ))}
        </div>
      </form>
    </Sheet>
  );
}

export function AskProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState<{ question: Question; done: (a: Answer) => void }[]>([]);
  const ask = useCallback<Ask>(
    (question) => new Promise((done) => setOpen((q) => [...q, { question, done }])),
    [],
  );
  const first = open[0];
  return (
    <AskContext.Provider value={ask}>
      {children}
      {first && (
        <QuestionSheet
          key={first.question.title}
          question={first.question}
          onAnswer={(answer) => {
            setOpen((q) => q.slice(1));
            first.done(answer);
          }}
        />
      )}
    </AskContext.Provider>
  );
}

export function useAsk(): Ask {
  const ask = useContext(AskContext);
  if (!ask) throw new Error("useAsk needs an AskProvider");
  return ask;
}
