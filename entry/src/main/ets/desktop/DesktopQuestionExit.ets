import { getArray, getString, parseJson } from 'connection';

export interface DesktopExitedQuestion {
  id: string;
  prompt: string;
}

export interface DesktopQuestionExit {
  interrupted: boolean;
  questions?: DesktopExitedQuestion[];
}

function exitedQuestions(args: string): DesktopExitedQuestion[] | undefined {
  const entries = getArray(parseJson(args), 'questions');
  if (entries === undefined || entries.length === 0) { return undefined; }
  const ids = new Set<string>();
  const questions: DesktopExitedQuestion[] = [];
  for (const entry of entries) {
    const id = getString(entry, 'id');
    const prompt = getString(entry, 'question');
    if (id === undefined || prompt === undefined || ids.has(id)) { return undefined; }
    ids.add(id);
    questions.push({ id: id, prompt: prompt });
  }
  return questions;
}

export function desktopQuestionExit(tool: string, code: string | undefined, args: string): DesktopQuestionExit | undefined {
  if (tool !== 'ask_user_question' || (code !== 'ASK_CANCELLED' && code !== 'ASK_ABORTED')) { return undefined; }
  return { interrupted: code === 'ASK_ABORTED', questions: exitedQuestions(args) };
}
