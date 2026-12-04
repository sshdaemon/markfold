export const READ_OWN_FILE = 'read-own-file';

export interface ReadOwnFileRequest {
  type: typeof READ_OWN_FILE;
}

export type ReadOwnFileReply = { text: string } | { error: string };
