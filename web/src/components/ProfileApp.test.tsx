import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiError, type ProfileClient } from '@/lib/api';
import { CvImportError, type CvExtractors } from '@/lib/cv-import';
import {
  CANDIDATE_ID,
  makeCandidate,
  makeCvPreview,
  makeIngestResult,
  makeStoredEvidence,
} from '@/test/fixtures';
import { ProfileApp } from './ProfileApp';

const CV = 'Synthetic CV line with Node.js and RabbitMQ. '.repeat(8);

function fakeClient(overrides: Partial<ProfileClient> = {}) {
  const base = {
    baseUrl: 'http://api.test',
    listCandidates: vi.fn<ProfileClient['listCandidates']>(async () => ({
      candidates: [makeCandidate()],
    })),
    previewCv: vi.fn<ProfileClient['previewCv']>(async () => makeCvPreview()),
    ingestCv: vi.fn<ProfileClient['ingestCv']>(async () => makeIngestResult()),
    listEvidence: vi.fn<ProfileClient['listEvidence']>(async () => ({
      count: 2,
      evidence: [
        makeStoredEvidence(),
        makeStoredEvidence({
          id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
          source: 'Skills',
          text: 'Messaging: RabbitMQ, Kafka. <b>not bold</b>',
        }),
      ],
    })),
    deleteCandidate: vi.fn<ProfileClient['deleteCandidate']>(async () => undefined),
  };
  // The overrides replace mocks with mocks; keep the mock types for the tests.
  return { ...base, ...overrides } as typeof base;
}

function fakeExtractors(overrides: Partial<CvExtractors> = {}): CvExtractors {
  return {
    pdf: vi.fn(async () => 'Text from the PDF. '.repeat(15)),
    docx: vi.fn(async () => 'Text from the DOCX. '.repeat(15)),
    ...overrides,
  };
}

type User = ReturnType<typeof userEvent.setup>;

function setup(
  client = fakeClient(),
  extractors = fakeExtractors(),
  options: { applyAccept?: boolean } = {},
) {
  const user = userEvent.setup({ applyAccept: options.applyAccept ?? true });
  render(<ProfileApp client={client} extractors={extractors} />);
  return { user, client, extractors };
}

async function pasteCv(user: User, text = CV) {
  await user.click(screen.getByLabelText('CV text'));
  await user.paste(text);
}

async function typeLabel(user: User, label = 'me') {
  await user.clear(screen.getByLabelText('Label'));
  await user.type(screen.getByLabelText('Label'), label);
}

async function fillValid(user: User, label = 'me') {
  await pasteCv(user);
  await typeLabel(user, label);
}

async function review(user: User) {
  await user.click(screen.getByRole('button', { name: 'Review' }));
  await screen.findByRole('heading', { name: 'Review before saving' });
}

function pdfFile(name = 'cv.pdf') {
  return new File([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31])], name, {
    type: 'application/pdf',
  });
}

describe('ProfileApp — page', () => {
  it('has one h1, the no-authentication banner and the page switch', async () => {
    setup();

    expect(screen.getByRole('heading', { level: 1, name: 'Your profile' })).toBeInTheDocument();
    expect(screen.getByRole('note')).toHaveTextContent(
      'Local use only: this API has no authentication yet',
    );
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).getByRole('link', { name: 'Analyze' })).toHaveAttribute('href', '/');
    const profileLink = within(nav).getByRole('link', { name: 'Profile' });
    expect(profileLink).toHaveAttribute('href', '/profile');
    expect(profileLink).toHaveAttribute('aria-current', 'page');
    await screen.findByText('synthetic-alex');
  });

  it('says the file never leaves the browser', () => {
    setup();

    expect(
      screen.getByText(/read and converted to text in this browser and never uploaded/i),
    ).toBeInTheDocument();
  });
});

describe('ProfileApp — importing a file', () => {
  it('offers a file picker for .txt, .pdf and .docx', () => {
    setup();
    const input = screen.getByLabelText(/Import a file/);
    expect(input).toHaveAttribute('type', 'file');
    expect(input.getAttribute('accept')).toMatch(/\.txt/);
    expect(input.getAttribute('accept')).toMatch(/\.pdf/);
    expect(input.getAttribute('accept')).toMatch(/\.docx/);
  });

  it('warns, without blocking, when a .txt file is not valid UTF-8, and stops warning once it is fixed', async () => {
    const { user } = setup();
    // "Café" in Latin-1: the é is the single byte 0xE9, which is not valid UTF-8.
    const latin1 = new File([new Uint8Array([0x43, 0x61, 0x66, 0xe9])], 'cv.txt', {
      type: 'text/plain',
    });

    await user.upload(screen.getByLabelText(/Import a file/), latin1);

    const textarea = screen.getByLabelText('CV text');
    await waitFor(() => expect(textarea).not.toHaveValue(''));
    const status = screen.getByRole('status', { name: 'File import' });
    expect(status).toHaveTextContent(
      'Some characters could not be read; check the text before continuing.',
    );
    // It is a notice, not an error: the text stays editable and nothing is blocked.
    expect(textarea).toBeEnabled();

    await user.clear(textarea);
    await user.type(textarea, 'Cafe');
    expect(status).not.toHaveTextContent('could not be read');
  });

  it('shows no such warning for a clean .txt file', async () => {
    const { user } = setup();
    const clean = new File(['Café résumé'], 'cv.txt', { type: 'text/plain' });

    await user.upload(screen.getByLabelText(/Import a file/), clean);

    await waitFor(() => expect(screen.getByLabelText('CV text')).toHaveValue('Café résumé'));
    expect(screen.getByRole('status', { name: 'File import' })).not.toHaveTextContent(
      'could not be read',
    );
  });

  it('puts the text of a .txt file in the editable textarea', async () => {
    const { user, extractors } = setup();
    const txt = new File(['Line one\r\nLine two'], 'cv.txt', { type: 'text/plain' });

    await user.upload(screen.getByLabelText(/Import a file/), txt);

    const textarea = screen.getByLabelText('CV text');
    await waitFor(() => expect(textarea).toHaveValue('Line one\nLine two'));
    expect(screen.getByRole('status', { name: 'File import' })).toHaveTextContent(
      'Loaded cv.txt (17 characters). Review and fix the text below.',
    );
    await user.type(textarea, '!');
    expect(textarea).toHaveValue('Line one\nLine two!');
    expect(extractors.pdf).not.toHaveBeenCalled();
    expect(extractors.docx).not.toHaveBeenCalled();
  });

  it('extracts a PDF and a DOCX through their extractors', async () => {
    const { user, extractors } = setup();

    await user.upload(screen.getByLabelText(/Import a file/), pdfFile());
    expect(await screen.findByDisplayValue(/Text from the PDF\./)).toBeInTheDocument();
    expect(extractors.pdf).toHaveBeenCalledTimes(1);

    const docx = new File([new Uint8Array([0x50, 0x4b, 0x03, 0x04])], 'cv.docx');
    await user.upload(screen.getByLabelText(/Import a file/), docx);
    expect(await screen.findByDisplayValue(/Text from the DOCX\./)).toBeInTheDocument();
    expect(extractors.docx).toHaveBeenCalledTimes(1);
  });

  it('shows a progress status while a file is being read', async () => {
    let finish: (text: string) => void = () => {};
    const extractors = fakeExtractors({
      pdf: () => new Promise<string>((resolve) => (finish = resolve)),
    });
    const { user } = setup(fakeClient(), extractors);

    await user.upload(screen.getByLabelText(/Import a file/), pdfFile());

    expect(await screen.findByText('Reading cv.pdf in your browser…')).toBeInTheDocument();
    finish('Done. '.repeat(10));
    expect(await screen.findByDisplayValue(/Done\./)).toBeInTheDocument();
  });

  it.each([
    [
      'an unsupported type',
      () => new File(['x'], 'cv.png', { type: 'image/png' }),
      'Unsupported file type. Use a .txt, .pdf or .docx file, or paste the text.',
    ],
    [
      'a file over 5 MB',
      () => {
        const file = pdfFile('big.pdf');
        Object.defineProperty(file, 'size', { value: 6 * 1024 * 1024 });
        return file;
      },
      'This file is 6.0 MB; the limit is 5 MB. Paste the text instead.',
    ],
  ])('shows a clear error for %s and keeps the text', async (_name, makeFile, message) => {
    const { user } = setup(fakeClient(), fakeExtractors(), { applyAccept: false });
    await pasteCv(user, 'my pasted text');

    await user.upload(screen.getByLabelText(/Import a file/), makeFile());

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(screen.getByLabelText('CV text')).toHaveValue('my pasted text');
  });

  it.each([
    ['encrypted', /password-protected or encrypted/],
    ['corrupt', /corrupt or is not a valid PDF or DOCX/],
    ['no_text', /no text layer[\s\S]*paste the text/i],
  ] as const)('shows the %s error from the extractor', async (kind, message) => {
    const extractors = fakeExtractors({
      pdf: vi.fn(async () => {
        throw new CvImportError(kind);
      }),
    });
    const { user } = setup(fakeClient(), extractors);

    await user.upload(screen.getByLabelText(/Import a file/), pdfFile());

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
  });

  it('keeps Review and Save disabled while a file is being read', async () => {
    let finish: (text: string) => void = () => {};
    const extractors = fakeExtractors({
      pdf: () => new Promise<string>((resolve) => (finish = resolve)),
    });
    const { user, client } = setup(fakeClient(), extractors);
    await fillValid(user);

    await user.upload(screen.getByLabelText(/Import a file/), pdfFile());
    await screen.findByText('Reading cv.pdf in your browser…');
    expect(screen.getByRole('button', { name: 'Review' })).toBeDisabled();

    finish('Done. '.repeat(40));
    await screen.findByDisplayValue(/Done\./);
    expect(screen.getByRole('button', { name: 'Review' })).toBeEnabled();
    expect(client.previewCv).not.toHaveBeenCalled();
  });

  it('clears the previous file error when a good file is picked', async () => {
    const extractors = fakeExtractors({
      pdf: vi
        .fn<CvExtractors['pdf']>()
        .mockRejectedValueOnce(new CvImportError('corrupt'))
        .mockResolvedValueOnce('Good text. '.repeat(20)),
    });
    const { user } = setup(fakeClient(), extractors);

    await user.upload(screen.getByLabelText(/Import a file/), pdfFile());
    await screen.findByRole('alert');
    await user.upload(screen.getByLabelText(/Import a file/), pdfFile());

    await screen.findByDisplayValue(/Good text\./);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('never renders file content as HTML', async () => {
    const { user } = setup();
    const html = '<img src=x onerror="document.title=1"><script>1</script>';

    await user.upload(
      screen.getByLabelText(/Import a file/),
      new File([html], 'cv.txt', { type: 'text/plain' }),
    );

    expect(await screen.findByDisplayValue(html)).toBeInTheDocument();
    expect(document.querySelector('img[src="x"]')).toBeNull();
  });
});

describe('ProfileApp — how-to panel', () => {
  it('is a collapsible "Get your CV as text" with steps for each app', async () => {
    const { user } = setup();
    const summary = screen.getByText('Get your CV as text');
    const details = summary.closest('details')!;
    expect(details).not.toHaveAttribute('open');

    await user.click(summary);

    expect(details).toHaveAttribute('open');
    for (const app of ['Word', 'Google Docs', 'Pages', 'PDF']) {
      expect(within(details).getByText(app, { exact: false })).toBeInTheDocument();
    }
    expect(details).toHaveTextContent(/Download.*Plain text/);
    expect(details).toHaveTextContent(/select all/i);
  });
});

describe('ProfileApp — settings', () => {
  it('validates the label like the API and explains the rule', async () => {
    const { user } = setup();
    await pasteCv(user);

    await typeLabel(user, 'My CV');
    expect(screen.getByText('Use only lowercase letters (a-z), digits and hyphens.')).toBeInTheDocument();
    expect(screen.getByLabelText('Label')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('button', { name: 'Review' })).toBeDisabled();

    await typeLabel(user, 'my-cv');
    expect(screen.getByLabelText('Label')).toHaveAttribute('aria-invalid', 'false');
    expect(screen.getByRole('button', { name: 'Review' })).toBeEnabled();
  });

  it('manages terms to hide as chips and explains what to add', async () => {
    const { user } = setup();
    const terms = screen.getByLabelText('Terms to hide');
    expect(screen.getByText(/full name, home address, city, ID numbers/i)).toBeInTheDocument();
    expect(screen.getByText(/emails, phone numbers and links are removed automatically/i)).toBeInTheDocument();
    expect(screen.getByText(/ignores case and accents/i)).toBeInTheDocument();

    await user.type(terms, 'Alex Example{Enter}');
    await user.type(terms, 'Main Street 12');
    await user.click(screen.getByRole('button', { name: 'Add term' }));

    const list = screen.getByRole('list', { name: 'Added terms' });
    expect(within(list).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      expect.stringContaining('Alex Example'),
      expect.stringContaining('Main Street 12'),
    ]);
    expect(terms).toHaveValue('');

    await user.type(terms, 'alex example{Enter}');
    expect(screen.getByText('That term is already in the list.')).toBeInTheDocument();
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);

    await user.click(screen.getByRole('button', { name: 'Remove term Alex Example' }));
    expect(within(list).getAllByRole('listitem')).toHaveLength(1);
  });

  it('does not submit or review when Enter is pressed in a settings field', async () => {
    const { user, client } = setup();
    await fillValid(user);

    await user.type(screen.getByLabelText('Terms to hide'), 'Alex{Enter}');
    await user.type(screen.getByLabelText('Label'), '{Enter}');

    expect(client.previewCv).not.toHaveBeenCalled();
  });

  it('validates the country and the authorized countries (two letters)', async () => {
    const { user } = setup();

    await user.type(screen.getByLabelText('Country'), 'ARG');
    expect(screen.getByLabelText('Country')).toHaveValue('AR');

    await user.type(screen.getByLabelText('Authorized countries'), 'x{Enter}');
    expect(screen.getByText('Use a country code of exactly two letters, for example AR.')).toBeInTheDocument();
    await user.clear(screen.getByLabelText('Authorized countries'));
    await user.type(screen.getByLabelText('Authorized countries'), 'uy{Enter}');
    const list = screen.getByRole('list', { name: 'Added authorized countries' });
    expect(within(list).getByText('UY')).toBeInTheDocument();
  });

  it('offers the UTC offset with friendly labels', () => {
    setup();
    const select = screen.getByLabelText('UTC offset');
    expect(within(select).getByRole('option', { name: 'Not set' })).toBeInTheDocument();
    expect(within(select).getByRole('option', { name: 'UTC-3' })).toHaveValue('-180');
    expect(within(select).getByRole('option', { name: 'UTC+5:30' })).toHaveValue('330');
  });
});

describe('ProfileApp — review', () => {
  it('disables Review and Save until the form is valid and reviewed', async () => {
    const { user } = setup();
    expect(screen.getByRole('button', { name: 'Review' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Save profile' })).toBeDisabled();

    await fillValid(user);
    expect(screen.getByRole('button', { name: 'Review' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Save profile' })).toBeDisabled();
  });

  it('requires at least 200 characters of text, with a counter', async () => {
    const { user } = setup();
    await pasteCv(user, 'short');
    await typeLabel(user);

    expect(screen.getByText(/Too short: add 195 more characters/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Review' })).toBeDisabled();
  });

  it('sends the exact request to the preview endpoint and shows what will be stored', async () => {
    const { user, client } = setup();
    await fillValid(user, 'my-cv');
    await user.type(screen.getByLabelText('Terms to hide'), 'Alex Example{Enter}');
    await user.type(screen.getByLabelText('Country'), 'ar');
    await user.type(screen.getByLabelText('Authorized countries'), 'ar{Enter}');
    await user.selectOptions(screen.getByLabelText('UTC offset'), 'UTC-3');

    await review(user);

    expect(client.previewCv).toHaveBeenCalledWith(
      {
        label: 'my-cv',
        text: CV.trim(),
        redactTerms: ['Alex Example'],
        profile: {
          countryCode: 'AR',
          authorizedCountries: ['AR'],
          utcOffsetMinutes: -180,
        },
      },
      expect.any(AbortSignal),
    );
    expect(client.ingestCv).not.toHaveBeenCalled();
    const region = screen.getByRole('region', { name: 'Review before saving' });
    expect(within(region).getByLabelText('Redacted CV text')).toHaveTextContent(
      '[REDACTED] lives in [REDACTED].',
    );
    expect(region).toHaveTextContent('1 email');
    expect(region).toHaveTextContent('1 phone number');
    expect(region).toHaveTextContent('0 links');
    expect(region).toHaveTextContent('2 hidden terms');
    expect(region).toHaveTextContent('4 evidence chunks');
    expect(region).toHaveTextContent(
      'This is exactly what will be stored and sent to Gemini',
    );
    expect(region).toHaveTextContent(/free tier.*may use/i);
    expect(screen.getByRole('button', { name: 'Save profile' })).toBeEnabled();
  });

  it('shows redacted text as plain text, not HTML', async () => {
    const preview = makeCvPreview({ redactedText: '<img src=x onerror="1"> [EMAIL]' });
    const { user } = setup(fakeClient({ previewCv: vi.fn(async () => preview) }));
    await fillValid(user);

    await review(user);

    expect(screen.getByLabelText('Redacted CV text')).toHaveTextContent('<img src=x onerror="1"> [EMAIL]');
    expect(document.querySelector('img[src="x"]')).toBeNull();
  });

  it('invalidates the review when the text changes', async () => {
    const { user } = setup();
    await fillValid(user);
    await review(user);

    await user.type(screen.getByLabelText('CV text'), ' more');

    expect(screen.getByRole('button', { name: 'Save profile' })).toBeDisabled();
    expect(screen.getByRole('status', { name: 'Review status' })).toHaveTextContent(
      'The text or the terms changed since this review. Review again before saving.',
    );
    expect(screen.queryByLabelText('Redacted CV text')).not.toBeInTheDocument();
  });

  it('invalidates the review when a term is added or removed', async () => {
    const { user } = setup();
    await fillValid(user);
    await review(user);

    await user.type(screen.getByLabelText('Terms to hide'), 'Alex{Enter}');
    expect(screen.getByRole('button', { name: 'Save profile' })).toBeDisabled();

    await review(user);
    expect(screen.getByRole('button', { name: 'Save profile' })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Remove term Alex' }));
    expect(screen.getByRole('button', { name: 'Save profile' })).toBeDisabled();
  });

  it('invalidates the review when a file replaces the text', async () => {
    const { user } = setup();
    await fillValid(user);
    await review(user);

    await user.upload(screen.getByLabelText(/Import a file/), pdfFile());
    await screen.findByDisplayValue(/Text from the PDF/);

    expect(screen.getByRole('button', { name: 'Save profile' })).toBeDisabled();
  });

  it('keeps the review when only the label or the attributes change', async () => {
    const { user } = setup();
    await fillValid(user);
    await review(user);

    await typeLabel(user, 'other');
    await user.type(screen.getByLabelText('Country'), 'UY');

    expect(screen.getByRole('button', { name: 'Save profile' })).toBeEnabled();
  });

  it('shows an API error from the preview and stays unreviewed', async () => {
    const client = fakeClient({
      previewCv: vi.fn(async () => {
        throw new ApiError('validation', 'The API rejected the request.', {
          details: ['text: too long'],
        });
      }),
    });
    const { user } = setup(client);
    await fillValid(user);

    await user.click(screen.getByRole('button', { name: 'Review' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('The API rejected the request.');
    expect(alert).toHaveTextContent('text: too long');
    expect(screen.getByRole('button', { name: 'Save profile' })).toBeDisabled();
  });

  it('shows "API not reachable" when the preview call fails to connect', async () => {
    const client = fakeClient({
      previewCv: vi.fn(async () => {
        throw new ApiError('network', 'API not reachable at http://api.test.');
      }),
    });
    const { user } = setup(client);
    await fillValid(user);

    await user.click(screen.getByRole('button', { name: 'Review' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('API not reachable at http://api.test.');
  });

  it('ignores a preview that arrives after the text changed', async () => {
    let answer: (value: ReturnType<typeof makeCvPreview>) => void = () => {};
    const client = fakeClient({
      previewCv: vi.fn<ProfileClient['previewCv']>(
        () => new Promise((resolve) => (answer = resolve)),
      ),
    });
    const { user } = setup(client);
    await fillValid(user);
    await user.click(screen.getByRole('button', { name: 'Review' }));

    await user.type(screen.getByLabelText('CV text'), ' edited');
    answer(makeCvPreview());

    await waitFor(() => expect(screen.getByRole('button', { name: 'Review' })).toBeEnabled());
    expect(screen.getByRole('button', { name: 'Save profile' })).toBeDisabled();
    expect(screen.queryByLabelText('Redacted CV text')).not.toBeInTheDocument();
  });
});

describe('ProfileApp — save', () => {
  it('saves the reviewed CV, shows progress and then the result, and refreshes the list', async () => {
    let finish: (value: ReturnType<typeof makeIngestResult>) => void = () => {};
    const client = fakeClient({
      ingestCv: vi.fn<ProfileClient['ingestCv']>(
        () => new Promise((resolve) => (finish = resolve)),
      ),
    });
    const { user } = setup(client);
    await screen.findByText('synthetic-alex');
    await fillValid(user, 'my-cv');
    await review(user);

    await user.click(screen.getByRole('button', { name: 'Save profile' }));

    expect(await screen.findByText(/Saving “my-cv”/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Saving/ })).toBeDisabled();
    expect(client.ingestCv).toHaveBeenCalledWith(
      expect.objectContaining({ label: 'my-cv', text: CV.trim() }),
      expect.any(AbortSignal),
    );

    client.listCandidates.mockResolvedValueOnce({
      candidates: [makeCandidate(), makeCandidate({ id: 'c'.repeat(8) + '-cccc-4ccc-8ccc-cccccccccccc', label: 'my-cv', evidenceCount: 4 })],
    });
    finish(makeIngestResult({ chunks: 4 }));

    expect(await screen.findByText('Profile “my-cv” saved: 4 evidence chunks stored.')).toBeInTheDocument();
    expect(client.listCandidates).toHaveBeenCalledTimes(2);
    expect(await screen.findByText('my-cv')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Analyze a posting' })).toHaveAttribute('href', '/');
  });

  it('warns before saving when the label already exists, and not otherwise', async () => {
    const { user } = setup();
    await screen.findByText('synthetic-alex');
    await pasteCv(user);

    await typeLabel(user, 'synthetic-alex');
    const warning = screen.getByRole('status', { name: 'Replace warning' });
    expect(warning).toHaveTextContent(
      'A profile named “synthetic-alex” already exists (20 evidence items). Saving replaces its stored evidence with this CV.',
    );

    await typeLabel(user, 'brand-new');
    expect(screen.getByRole('status', { name: 'Replace warning' })).toBeEmptyDOMElement();
  });

  it('shows a save failure and keeps the review so the user can retry', async () => {
    const client = fakeClient({
      ingestCv: vi.fn(async () => {
        throw new ApiError('rate_limited', 'Gemini rate limit reached. Wait a minute and retry.');
      }),
    });
    const { user } = setup(client);
    await fillValid(user);
    await review(user);

    await user.click(screen.getByRole('button', { name: 'Save profile' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Gemini rate limit reached. Wait a minute and retry.');
    expect(screen.getByRole('button', { name: 'Save profile' })).toBeEnabled();
    expect(client.listCandidates).toHaveBeenCalledTimes(1);
  });
});

describe('ProfileApp — stored profiles', () => {
  it('lists the stored profiles with their evidence count', async () => {
    setup();

    const list = await screen.findByRole('list', { name: 'Stored profiles' });
    expect(within(list).getByText('synthetic-alex')).toBeInTheDocument();
    expect(within(list).getByText(/20 evidence items/)).toBeInTheDocument();
  });

  it('shows an empty state and a load error with a reload button', async () => {
    const empty = fakeClient({ listCandidates: vi.fn(async () => ({ candidates: [] })) });
    const first = setup(empty);
    expect(await screen.findByText('No profile stored yet.')).toBeInTheDocument();
    first.client.listCandidates.mockRejectedValueOnce(new ApiError('network', 'API not reachable at http://api.test.'));
    await first.user.click(screen.getByRole('button', { name: 'Refresh' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('API not reachable at http://api.test.');
    await first.user.click(screen.getByRole('button', { name: 'Refresh' }));
    expect(await screen.findByText('No profile stored yet.')).toBeInTheDocument();
  });

  it('shows the stored evidence as plain text and hides it again', async () => {
    const { user, client } = setup();
    await user.click(await screen.findByRole('button', { name: 'View evidence for synthetic-alex' }));

    expect(client.listEvidence).toHaveBeenCalledWith(CANDIDATE_ID, expect.any(AbortSignal));
    const evidence = await screen.findByRole('list', { name: 'Stored evidence of synthetic-alex' });
    expect(within(evidence).getAllByRole('listitem')).toHaveLength(2);
    expect(evidence).toHaveTextContent('Messaging: RabbitMQ, Kafka. <b>not bold</b>');
    expect(evidence.querySelector('b')).toBeNull();
    expect(screen.getByText(/Check that nothing personal remains/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Hide evidence for synthetic-alex' }));
    expect(screen.queryByRole('list', { name: 'Stored evidence of synthetic-alex' })).not.toBeInTheDocument();
  });

  it('shows an error when the evidence cannot be loaded', async () => {
    const client = fakeClient({
      listEvidence: vi.fn(async () => {
        throw new ApiError('not_found', 'Not found.');
      }),
    });
    const { user } = setup(client);

    await user.click(await screen.findByRole('button', { name: 'View evidence for synthetic-alex' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Not found.');
  });

  it('asks for confirmation before deleting, and Cancel deletes nothing', async () => {
    const { user, client } = setup();
    await user.click(await screen.findByRole('button', { name: 'Delete synthetic-alex' }));

    const dialog = screen.getByRole('alertdialog', { name: 'Delete profile “synthetic-alex”?' });
    expect(dialog).toHaveTextContent('20 evidence items');
    expect(dialog).toHaveTextContent(/stored analyses/i);
    expect(client.deleteCandidate).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(client.deleteCandidate).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Delete synthetic-alex' })).toHaveFocus();
  });

  it('closes the dialog with Escape', async () => {
    const { user, client } = setup();
    await user.click(await screen.findByRole('button', { name: 'Delete synthetic-alex' }));

    await user.keyboard('{Escape}');

    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(client.deleteCandidate).not.toHaveBeenCalled();
  });

  it('deletes after confirmation and refreshes the list', async () => {
    const { user, client } = setup();
    await user.click(await screen.findByRole('button', { name: 'Delete synthetic-alex' }));
    client.listCandidates.mockResolvedValueOnce({ candidates: [] });

    await user.click(screen.getByRole('button', { name: 'Delete profile' }));

    expect(client.deleteCandidate).toHaveBeenCalledWith(CANDIDATE_ID, expect.any(AbortSignal));
    expect(await screen.findByText('No profile stored yet.')).toBeInTheDocument();
    expect(screen.getByRole('status', { name: 'Profile status' })).toHaveTextContent('Profile “synthetic-alex” deleted.');
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('shows a delete failure and keeps the profile', async () => {
    const client = fakeClient({
      deleteCandidate: vi.fn(async () => {
        throw new ApiError('server', 'The API answered with an unexpected error (HTTP 500).');
      }),
    });
    const { user } = setup(client);
    await user.click(await screen.findByRole('button', { name: 'Delete synthetic-alex' }));

    await user.click(screen.getByRole('button', { name: 'Delete profile' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('HTTP 500');
    expect(screen.getByText('synthetic-alex')).toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });
});
