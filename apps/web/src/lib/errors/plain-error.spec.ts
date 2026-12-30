import createErrorHandlerModule = require('next/dist/server/app-render/create-error-handler');

import {
  ApiError, errorStatus, OFFLINE_MESSAGE, OUTDATED_PAGE_MESSAGE, plainApiMessage, plainError, READ_ONLY_MESSAGE, SERVER_FAULT_MESSAGE, signInProblem,
  SIGNED_OUT_MESSAGE, UNREACHABLE_MESSAGE,
} from './plain-error';

const ID = '0a1b2c3d-1111-2222-3333-444455556666';

describe('plainApiMessage', () => {
  it('keeps a business message that is already plain', () => {
    for (const text of ['Reverse the payments first', 'The class must end after it starts, on the same day.']) expect(plainApiMessage(409, text)).toBe(text);
  });

  it.each([
    ['firstName should not be empty', 'Enter the first name.'],
    ['email must be an email', 'Enter a valid email address.'],
    ['amount must be a positive number', 'The amount must be more than 0.'],
    ['subjectId must be a UUID', 'Choose the subject from the list.'],
    ['scheduledAt must be a valid ISO 8601 date string', 'Choose a valid date and time.'],
    ['dueDate must be a valid real calendar date', 'Choose a valid due date.'],
    ['students.0.gradeId should not be empty', 'Enter the grade.'],
    ['property colour should not exist', OUTDATED_PAGE_MESSAGE],
  ])('turns the form check "%s" into words', (raw, plain) => {
    expect(plainApiMessage(400, [raw])).toBe(plain);
  });

  it('says one thing per field and at most three', () => {
    expect(plainApiMessage(400, ['email should not be empty', 'email must be an email'])).toBe('Enter the email.');
    const many = plainApiMessage(400, ['aa should not be empty', 'bb should not be empty', 'cc should not be empty', 'dd should not be empty']);
    expect(many).toBe('Enter the aa. Enter the bb. Enter the cc. Then check the other fields.');
  });

  it('never shows permission codes, and says who can help', () => {
    expect(plainApiMessage(403, 'Access denied. Required permissions: mentoring.stage.verify')).toBe('You do not have permission to verify stages. Ask your manager for access.');
    expect(plainApiMessage(403, 'Access denied. Required permissions: some.new.code')).toBe('You do not have permission to do this. Ask your manager for access.');
    expect(plainApiMessage(403, 'Forbidden resource')).toBe('You do not have permission to do this. Ask your manager for access.');
    expect(plainApiMessage(403, 'You have read-only access. Mutation operations are forbidden.')).toBe(READ_ONLY_MESSAGE);
    expect(plainApiMessage(403, 'Sales Head can view demos but not change them.')).toBe('Sales Head can view demos but not change them.');
  });

  it('takes record numbers and system codes out of a sentence', () => {
    expect(plainApiMessage(404, `Employee with ID ${ID} not found`)).toBe('This employee could not be found. Refresh the page and try again.');
    expect(plainApiMessage(404, 'That student could not be found.')).toBe('That student could not be found.');
    expect(plainApiMessage(409, "Cannot withdraw offer in terminal status 'PENDING_APPROVAL'.")).toBe('Cannot withdraw offer that is already pending approval.');
    expect(plainApiMessage(409, 'Booking changed; reload and retry')).toBe('Booking changed. Refresh the page and try again.');
    expect(plainApiMessage(400, `Bill for 'X' (${ID}) is closed`)).not.toContain('0a1b');
  });

  it.each([
    [401, 'Unauthorized', SIGNED_OUT_MESSAGE],
    [500, 'connect ECONNREFUSED 10.0.0.5:5432', SERVER_FAULT_MESSAGE],
    [502, undefined, UNREACHABLE_MESSAGE],
    [503, undefined, UNREACHABLE_MESSAGE],
    [413, undefined, 'This file is too big. Choose a smaller one.'],
    [429, 'ThrottlerException: Too Many Requests', 'Too many tries. Wait a minute, then try again.'],
    [404, 'Not Found', 'This record could not be found. Refresh the page and try again.'],
    [404, 'Cannot GET /api/v1/old', OUTDATED_PAGE_MESSAGE],
    [409, undefined, 'This was changed by someone else. Refresh the page and try again.'],
    [400, 'Bad Request', 'Some details are missing or wrong. Check the form and try again.'],
  ])('status %i with "%s"', (status, raw, plain) => {
    expect(plainApiMessage(status, raw)).toBe(plain);
  });
});

describe('signInProblem', () => {
  it('says the password is wrong rather than "signed out", and keeps the reason an account is off', () => {
    expect(signInProblem(401, 'Invalid email or password')).toBe('The email or password is wrong. Try again.');
    expect(signInProblem(401, 'Account is not active. Contact your administrator.')).toBe('Account is not active. Contact your administrator.');
    expect(signInProblem(502)).toBe(UNREACHABLE_MESSAGE);
  });
});

describe('plainError', () => {
  it('uses the fallback, with a next step, when the error has nothing a person can use', () => {
    for (const thrown of [undefined, null, {}, new TypeError("Cannot read properties of undefined (reading 'x')"), new Error('An error occurred in the Server Components render.')]) {
      expect(plainError(thrown, 'Could not save the lead.')).toBe('Could not save the lead. Try again.');
    }
    expect(plainError(new ApiError(500, 'boom'), 'Could not save the lead.')).toBe('Could not save the lead. Try again.');
    expect(plainError(undefined)).toBe(SERVER_FAULT_MESSAGE);
  });

  it('knows a lost connection, an old page and an ended session', () => {
    const inBrowser = global as { window?: unknown };
    inBrowser.window = {};
    try {
      expect(plainError(new TypeError('Failed to fetch'), 'Could not save.')).toBe(OFFLINE_MESSAGE);
    } finally {
      delete inBrowser.window;
    }
    expect(plainError(new TypeError('fetch failed'))).toBe(UNREACHABLE_MESSAGE);
    expect(plainError(new Error('Failed to find Server Action "abc"'))).toBe(OUTDATED_PAGE_MESSAGE);
    expect(plainError(new Error('UNAUTHORIZED'))).toBe(SIGNED_OUT_MESSAGE);
  });

  it('reads the sentence and the status back from the digest, which is all a production build sends to the browser', () => {
    const sent = { message: 'An error occurred in the Server Components render.', digest: new ApiError(403, 'Forbidden').digest };
    expect(plainError(sent, 'Could not save.')).toBe('You do not have permission to do this. Ask your manager for access.');
    expect(errorStatus(sent)).toBe(403);
    expect(errorStatus(new Error('x'))).toBeNull();
  });

  // If a Next.js upgrade starts to overwrite digests, every refusal would read "Try again" in production. This fails first.
  it('the installed Next.js keeps an error\'s own digest', () => {
    const { createErrorHandler } = createErrorHandlerModule as unknown as { createErrorHandler: (o: object) => (e: unknown, i?: unknown) => string };
    const handle = createErrorHandler({ source: 'flightData', dev: false, isNextExport: false, errorLogger: async () => undefined, digestErrorsMap: new Map(), allCapturedErrors: [], silenceLogger: () => true });
    const error = new ApiError(409, 'Reverse the payments first');
    expect(handle(error, {})).toBe(error.digest);
  });
});
