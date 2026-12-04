import { READ_OWN_FILE, type ReadOwnFileReply, type ReadOwnFileRequest } from './shared/messages.ts';
import { readText } from './shared/read.ts';

// A file:// page cannot fetch itself, so the viewer asks for its own file here.
// Only the sender's own address is read, never one named in the message.
chrome.runtime.onMessage.addListener(
  (message: ReadOwnFileRequest | undefined, sender, sendResponse: (reply: ReadOwnFileReply) => void) => {
    if (message?.type !== READ_OWN_FILE || !sender.url?.startsWith('file:///')) return false;
    readText(sender.url.split('#')[0] as string).then(
      (text) => sendResponse({ text }),
      (error: unknown) => sendResponse({ error: String(error) }),
    );
    return true;
  },
);
