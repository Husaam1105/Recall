export type Rating = 'green' | 'yellow' | 'red';
export type Mode = 'normal' | 'low';
export type Slot = 'A' | 'B' | 'C';
export type Knowledge = 'never' | 'attempted' | 'confident';
/** pending: not answered yet. released: left unanswered, back in the pool. returned: put back by a fresh restart. */
export type Outcome = 'pending' | 'rated' | 'skipped' | 'not_seen' | 'released' | 'returned';
/** completed: at least one rating, moves the session clock. closed: no ratings, does not. */
export type SessionStatus = 'active' | 'completed' | 'closed';

export interface Problem {
  id: string; name: string; topic: string; difficulty: 'Easy' | 'Medium' | 'Hard';
  order: number; premium: boolean;
  leetcode: string | null; neetcode: string | null; takeuforward: string | null; geeksforgeeks: string | null; video: string | null;
}
export type ListId = 'blind75' | 'neetcode150' | 'neetcode250' | 'striver' | 'bigtech' | 'all';
export interface ProblemState { problemId: string; knowledge: Knowledge; queuedAt: number | null; paused: boolean }
export interface Attempt {
  id: string; itemId: string; problemId: string; sessionSeq: number; position: number; mode: Mode;
  rating: Rating; originalRating: Rating; note: string; seconds: number | null; revealed: boolean;
  createdAt: number; editedAt: number | null;
}
export interface SessionItem { id: string; sessionId: string; problemId: string; slot: Slot; position: number; outcome: Outcome; prevKnowledge: Knowledge | null }
export interface Session {
  id: string; seq: number | null; mode: Mode; status: SessionStatus; createdAt: number; lastActivityAt: number | null;
  endedAt: number | null; remindedAt: number | null; nudgedAt: number | null; snoozedUntil: number | null;
}
export interface Settings {
  onboarded: boolean;
  /** Where new problems come from. */
  list: ListId;
  /** Empty means revision only. */
  currentTopic: string; timezone: string; site: 'neetcode' | 'leetcode'; theme: 'system' | 'light' | 'dark';
  reminderMinutes: number; remindersPaused: boolean;
}
export interface AppState {
  account: { username: string; owner: boolean };
  settings: Settings; problemStates: ProblemState[]; attempts: Attempt[]; sessions: Session[]; items: SessionItem[];
  push: { publicKey: string | null; devices: number };
}
