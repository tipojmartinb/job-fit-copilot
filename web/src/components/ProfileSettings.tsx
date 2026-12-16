'use client';

import { useId, useState } from 'react';
import {
  AUTHORIZED_MAX,
  LABEL_MAX_CHARS,
  TERMS_MAX,
  UTC_OFFSET_OPTIONS,
  addCountry,
  addTerm,
  checkCountry,
  checkLabel,
} from '@/lib/profile-form';
import { ChipInput } from './ChipInput';
import { field, fieldLabel, muted } from './ui';

interface ProfileSettingsProps {
  label: string;
  onLabelChange: (label: string) => void;
  terms: readonly string[];
  onTermsChange: (terms: string[]) => void;
  country: string;
  onCountryChange: (country: string) => void;
  authorized: readonly string[];
  onAuthorizedChange: (countries: string[]) => void;
  utcOffset: string;
  onUtcOffsetChange: (minutes: string) => void;
}

function FieldProblem({ id, message }: { id: string; message: string }) {
  return (
    <p
      id={id}
      className="mt-2 flex items-start gap-1.5 text-sm font-medium text-red-800 dark:text-red-200"
    >
      <span aria-hidden="true">▲</span>
      <span>{message}</span>
    </p>
  );
}

/** Label, terms to hide, country, authorized countries and UTC offset. */
export function ProfileSettings({
  label,
  onLabelChange,
  terms,
  onTermsChange,
  country,
  onCountryChange,
  authorized,
  onAuthorizedChange,
  utcOffset,
  onUtcOffsetChange,
}: ProfileSettingsProps) {
  const id = useId();
  const [countryTouched, setCountryTouched] = useState(false);
  const labelCheck = checkLabel(label);
  const showLabelProblem = label !== '' && !labelCheck.valid;
  const countryCheck = checkCountry(country);
  const showCountryProblem =
    !countryCheck.valid && (countryTouched || country.length >= 2);

  return (
    <div className="space-y-7">
      <div>
        <label htmlFor={`${id}-label`} className={fieldLabel}>
          Label
        </label>
        <p id={`${id}-label-hint`} className={`mb-2 text-sm ${muted}`}>
          The name of this profile in the app, for example “me”. Lowercase
          letters, digits and hyphens, up to {LABEL_MAX_CHARS} characters.
        </p>
        <input
          id={`${id}-label`}
          type="text"
          value={label}
          maxLength={LABEL_MAX_CHARS + 20}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="me"
          aria-invalid={showLabelProblem}
          aria-describedby={
            showLabelProblem
              ? `${id}-label-hint ${id}-label-problem`
              : `${id}-label-hint`
          }
          onChange={(event) => onLabelChange(event.target.value)}
          className={`${field} min-h-11 sm:max-w-sm`}
        />
        {showLabelProblem ? (
          <FieldProblem
            id={`${id}-label-problem`}
            message={labelCheck.message}
          />
        ) : null}
      </div>

      <ChipInput
        label="Terms to hide"
        hint={
          <>
            Add your full name, home address, city, ID numbers (passport, tax or
            license numbers) and anything else that identifies you. Emails,
            phone numbers and links are removed automatically. Matching ignores
            case and accents, so “José” also hides “jose”.
          </>
        }
        items={terms}
        onAdd={(value) => {
          const result = addTerm(terms, value);
          if (result.error === null) onTermsChange(result.terms);
          return result.error;
        }}
        onRemove={(term) => onTermsChange(terms.filter((t) => t !== term))}
        addLabel="Add term"
        listLabel="Added terms"
        removeLabel={(term) => `Remove term ${term}`}
        placeholder="Your full name"
        counter={`${terms.length} of ${TERMS_MAX} terms`}
      />

      <div className="grid gap-7 sm:grid-cols-2">
        <div>
          <label htmlFor={`${id}-country`} className={fieldLabel}>
            Country
          </label>
          <p id={`${id}-country-hint`} className={`mb-2 text-sm ${muted}`}>
            Where you live, as a two-letter code (AR, UY, ES).
          </p>
          <input
            id={`${id}-country`}
            type="text"
            value={country}
            maxLength={2}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            placeholder="AR"
            aria-invalid={showCountryProblem}
            aria-describedby={
              showCountryProblem
                ? `${id}-country-hint ${id}-country-problem`
                : `${id}-country-hint`
            }
            onChange={(event) =>
              onCountryChange(event.target.value.toUpperCase())
            }
            onBlur={() => setCountryTouched(true)}
            className={`${field} min-h-11 uppercase sm:max-w-32`}
          />
          {showCountryProblem ? (
            <FieldProblem
              id={`${id}-country-problem`}
              message={countryCheck.message}
            />
          ) : null}
        </div>

        <div>
          <label htmlFor={`${id}-offset`} className={fieldLabel}>
            UTC offset
          </label>
          <p id={`${id}-offset-hint`} className={`mb-2 text-sm ${muted}`}>
            Your usual time zone, used to flag postings with incompatible
            hours.
          </p>
          <div className="relative sm:max-w-xs">
            <select
              id={`${id}-offset`}
              value={utcOffset}
              aria-describedby={`${id}-offset-hint`}
              onChange={(event) => onUtcOffsetChange(event.target.value)}
              className={`${field} min-h-11 appearance-none pr-11`}
            >
              <option value="">Not set</option>
              {UTC_OFFSET_OPTIONS.map((option) => (
                <option key={option.minutes} value={String(option.minutes)}>
                  {option.label}
                </option>
              ))}
            </select>
            <svg
              aria-hidden="true"
              viewBox="0 0 20 20"
              fill="none"
              className="pointer-events-none absolute top-1/2 right-4 size-4 -translate-y-1/2 text-violet-700 dark:text-violet-300"
            >
              <path
                d="M5 7.5l5 5 5-5"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
        </div>
      </div>

      <ChipInput
        label="Authorized countries"
        hint="Countries where you can work without sponsorship, as two-letter codes. Used for work-authorization flags."
        items={authorized}
        onAdd={(value) => {
          const result = addCountry(authorized, value);
          if (result.error === null) onAuthorizedChange(result.countries);
          return result.error;
        }}
        onRemove={(code) => onAuthorizedChange(authorized.filter((c) => c !== code))}
        addLabel="Add country"
        listLabel="Added authorized countries"
        removeLabel={(code) => `Remove country ${code}`}
        placeholder="AR"
        maxLength={2}
        autoCapitalize="characters"
        counter={`${authorized.length} of ${AUTHORIZED_MAX} countries`}
      />
    </div>
  );
}
