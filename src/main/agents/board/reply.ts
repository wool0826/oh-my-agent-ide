// What a board tool gives back: its text, or its text as an error (split from dispatcher.ts, T-0588).

export const ok = (text: string) => ({ content: [{ type: 'text' as const, text }] });
export const fail = (text: string) => ({ content: [{ type: 'text' as const, text }], isError: true });
