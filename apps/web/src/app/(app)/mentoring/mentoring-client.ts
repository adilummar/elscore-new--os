import { mentoringApiAction } from './actions';
import { addSubjectToListAction, getMyAvailabilityAction, getTutorAvailabilityAction, getMyCalendarAction, getTutorCalendarAction, saveMyAvailabilityAction, saveTutorAvailabilityAction } from './schedule-actions';
import { AvailabilityWindow } from './tutor-availability';
import { plainError } from '@/lib/errors/plain-error';

/**
 * Client-side wrapper over the Mentoring server action. Any failure, including a lost connection, becomes an Error whose
 * message is a plain sentence, so every screen's `catch (e) { setError(e.message) }` shows something a person can act on.
 */
export async function mentoringApi(path: string, method: 'GET' | 'POST' | 'PUT' | 'PATCH' = 'GET', body?: unknown): Promise<any> {
  return unwrap<any>(mentoringApiAction(path, method, body));
}

/** Adds a subject to the shared subject list. The API allows it only for people who manage reference data. */
export async function addSubjectToList(name: string): Promise<void> {
  const clean = name.trim();
  const code = clean.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 50);
  if (!code) throw new Error('Enter a subject name');
  await unwrap(addSubjectToListAction(code, clean));
}

interface AvailabilityReply {
  name: string;
  windows: AvailabilityWindow[];
}

async function unwrap<T>(reply: Promise<{ ok: true; data: unknown } | { ok: false; message: string }>): Promise<T> {
  const result = await reply.catch((error: unknown) => ({ ok: false as const, message: plainError(error) }));
  if (!result.ok) throw new Error(plainError(result));
  return result.data as T;
}

/** A tutor's working hours (HR staff), and saving them. The API checks the permission and the ranges again. */
export const getTutorAvailability = async (tutorProfileId: string) => unwrap<AvailabilityReply>(getTutorAvailabilityAction(tutorProfileId));
export const saveTutorAvailability = async (tutorProfileId: string, windows: AvailabilityWindow[]) => unwrap<AvailabilityReply>(saveTutorAvailabilityAction(tutorProfileId, windows));
/** The signed-in tutor's own working hours. */
export const getMyAvailability = async () => unwrap<AvailabilityReply>(getMyAvailabilityAction());
export const saveMyAvailability = async (windows: AvailabilityWindow[]) => unwrap<AvailabilityReply>(saveMyAvailabilityAction(windows));

/** The signed-in tutor's own classes for a range of dates (at most a month). */
export const getMyCalendar = async (from: string, to: string) =>
  unwrap<import('../tutors/[id]/TutorTimetable').TutorCalendar>(getMyCalendarAction(from, to));

/** A tutor's timetable for a range of dates (at most a month). */
export const getTutorCalendar = async (tutorProfileId: string, from: string, to: string) =>
  unwrap<import('../tutors/[id]/TutorTimetable').TutorCalendar>(getTutorCalendarAction(tutorProfileId, from, to));
