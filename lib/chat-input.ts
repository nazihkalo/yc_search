type ChatHandler = (text: string) => void;

let handler: ChatHandler | null = null;
const queued: string[] = [];

/**
 * Send a message to the chat as if the user typed it. Works from anywhere on the page
 * (welcome prompts, explore panel, follow-up buttons). Messages sent before the chat
 * has mounted are held and delivered once it registers.
 */
export function sendToChat(text: string) {
  const trimmed = text.trim();
  if (!trimmed) return;
  if (handler) handler(trimmed);
  else queued.push(trimmed);
}

export function registerChatHandler(next: ChatHandler) {
  handler = next;
  while (queued.length > 0) {
    const text = queued.shift();
    if (text) next(text);
  }
  return () => {
    if (handler === next) handler = null;
  };
}
