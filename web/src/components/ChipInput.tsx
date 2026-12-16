'use client';

import {
  useId,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import { chip, field, fieldLabel, muted, secondaryButton } from './ui';

interface ChipInputProps {
  /** Visible label of the input, also its accessible name. */
  label: string;
  /** Help text under the label (kept visible, linked to the input). */
  hint?: ReactNode;
  items: readonly string[];
  /** Returns an error message to show, or `null` when the value was accepted. */
  onAdd: (value: string) => string | null;
  onRemove: (item: string) => void;
  addLabel: string;
  /** Accessible name of the list of chips. */
  listLabel: string;
  removeLabel: (item: string) => string;
  placeholder?: string;
  maxLength?: number;
  autoCapitalize?: 'none' | 'characters';
  /** Small text under the input, for example "2 of 20 terms". */
  counter?: string;
}

/** A text input that turns entries into removable chips (Enter or the button). */
export function ChipInput({
  label,
  hint,
  items,
  onAdd,
  onRemove,
  addLabel,
  listLabel,
  removeLabel,
  placeholder,
  maxLength,
  autoCapitalize = 'none',
  counter,
}: ChipInputProps) {
  const id = useId();
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);

  function add() {
    const failure = onAdd(value);
    setError(failure);
    if (failure === null) setValue('');
  }

  function onInputKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter') {
      // Enter adds a chip; it never submits or triggers anything else.
      event.preventDefault();
      add();
    }
  }

  const describedBy = [
    hint ? `${id}-hint` : null,
    error !== null ? `${id}-error` : null,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div>
      <label htmlFor={`${id}-input`} className={fieldLabel}>
        {label}
      </label>
      {hint ? (
        <p id={`${id}-hint`} className={`mb-2 text-sm ${muted}`}>
          {hint}
        </p>
      ) : null}
      <div className="flex gap-2">
        <input
          id={`${id}-input`}
          type="text"
          value={value}
          maxLength={maxLength}
          placeholder={placeholder}
          autoComplete="off"
          autoCapitalize={autoCapitalize}
          spellCheck={false}
          aria-invalid={error !== null}
          aria-describedby={describedBy || undefined}
          onChange={(event) => {
            setValue(event.target.value);
            setError(null);
          }}
          onKeyDown={onInputKeyDown}
          className={`${field} min-h-11 min-w-0 flex-1`}
        />
        <button
          type="button"
          onClick={add}
          className={`${secondaryButton} min-h-11`}
        >
          {addLabel}
        </button>
      </div>
      {error !== null ? (
        <p
          id={`${id}-error`}
          className="mt-2 flex items-start gap-1.5 text-sm font-medium text-red-800 dark:text-red-200"
        >
          <span aria-hidden="true">▲</span>
          <span>{error}</span>
        </p>
      ) : null}
      {counter ? <p className={`mt-1.5 text-xs ${muted}`}>{counter}</p> : null}
      {items.length > 0 ? (
        <ul aria-label={listLabel} className="mt-3 flex flex-wrap gap-2">
          {items.map((item) => (
            <li key={item} className={chip}>
              <span className="break-all">{item}</span>
              <button
                type="button"
                aria-label={removeLabel(item)}
                onClick={() => onRemove(item)}
                className="inline-flex size-7 items-center justify-center rounded-full text-violet-800 hover:bg-violet-200 dark:text-violet-100 dark:hover:bg-white/20"
              >
                <span aria-hidden="true">×</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
