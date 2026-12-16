import { textLink } from './ui';

interface ClearButtonProps {
  /** Names the field for assistive technology, for example "job posting". */
  field: string;
  onClear: () => void;
  disabled?: boolean;
}

/** Empties a text field in one click. Rendered by the caller only while the field has text. */
export function ClearButton({ field, onClear, disabled = false }: ClearButtonProps) {
  return (
    <button
      type="button"
      onClick={onClear}
      disabled={disabled}
      aria-label={`Clear ${field}`}
      className={`${textLink} min-h-6 text-sm disabled:cursor-not-allowed disabled:no-underline disabled:opacity-50`}
    >
      Clear
    </button>
  );
}
