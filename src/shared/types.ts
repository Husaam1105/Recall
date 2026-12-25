export type Rating = 'green' | 'yellow' | 'red';
/** low: the old one-question session. No longer created, but still in people's history. */
export type Mode = 'normal' | 'low';
export type Difficulty = 'Easy' | 'Medium' | 'Hard';
export type Slot = 'A' | 'B' | 'C';
export type Knowledge = 'never' | 'attempted' | 'confident';
/** pending: not answered yet. released: left unanswered, back in the pool. returned: put aside by a swap. */
export type Outcome = 'pending' | 'rated' | 'skipped' | 'not_seen' | 'released' | 'returned';
/** completed: at least one rating, moves the session clock. closed: no ratings, does not. */
export type SessionStatus = 'active' | 'completed' | 'closed';

export interface Problem {
  id: string; name: string; topic: string; difficulty: Difficulty;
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
/** What was asked for (no difficulties or topics means any), and the ids of each set of questions shown so far. */
export interface Plan { size: number; difficulties: Difficulty[]; topics: string[]; sets: string[][]; at: number }
export interface Session {
  id: string; seq: number | null; mode: Mode; status: SessionStatus; createdAt: number; lastActivityAt: number | null;
  endedAt: number | null; remindedAt: number | null; nudgedAt: number | null; snoozedUntil: number | null; plan: Plan;
}
export interface Settings {
  onboarded: boolean;
  /** Where new problems come from. */
  list: ListId;
  /** Empty means revision only. */
  currentTopic: string; timezone: string; site: 'neetcode' | 'leetcode'; theme: 'system' | 'light' | 'dark';
  reminderMinutes: number; remindersPaused: boolean;
  /** The usual session. No difficulties or topics means any. */
  sessionSize: number; difficulties: Difficulty[]; topics: string[];
}
export interface AppState {
  account: { username: string; owner: boolean };
  settings: Settings; problemStates: ProblemState[]; attempts: Attempt[]; sessions: Session[]; items: SessionItem[];
  push: { publicKey: string | null; devices: number };
}
