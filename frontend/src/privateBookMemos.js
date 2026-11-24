const MEMO_PREFIX = 'bookmarked.privateMemo.';
const SAVED_SUFFIX = /\.saved(?:\.v[23])?$/;

export function memoBookKey({ isbn13, bookId }) {
  return isbn13?.trim() || (bookId && `book-${bookId}`);
}

export function memoStorageKey(userId, bookKey) {
  return `${MEMO_PREFIX}${userId}.${bookKey}`;
}

export function readMemo(key, legacyKey) {
  const stored = localStorage.getItem(key);
  if (stored !== null) {
    try {
      const { content, page } = JSON.parse(stored) ?? {};
      if (typeof content === 'string') return { content, page: Number.isSafeInteger(page) ? String(page) : '' };
    } catch { /* Try the older text-only memo. */ }
  }
  const content = localStorage.getItem(legacyKey);
  return content === null ? null : { content, page: '' };
}

export function readSavedMemos(storageKey) {
  const stored = localStorage.getItem(storageKey + ".saved.v3");
  if (stored !== null) {
    try {
      const entries = JSON.parse(stored);
      if (Array.isArray(entries)) {
        return entries.filter(entry => typeof entry?.content === 'string')
          .map((entry, index) => ({ ...entry, id: entry.id ?? `legacy-${index}` }));
      }
    } catch { /* Try the older single saved memo. */ }
  }
  const previous = readMemo(`${storageKey}.saved.v2`, `${storageKey}.saved`);
  return previous?.content.trim()
    ? [{ id: 'legacy-0', content: previous.content, page: previous.page ? Number(previous.page) : null }]
    : [];
}

export function writeSavedMemos(storageKey, memos) {
  localStorage.setItem(`${storageKey}.saved.v3`, JSON.stringify(memos));
  localStorage.removeItem(`${storageKey}.saved.v2`);
  localStorage.removeItem(`${storageKey}.saved`);
}

export function removeSavedMemo(storageKey, memoId) {
  const remaining = readSavedMemos(storageKey).filter(memo => memo.id !== memoId);
  writeSavedMemos(storageKey, remaining);
  return remaining;
}

export function readMemoHistory(userId) {
  if (!userId) return [];
  const prefix = memoStorageKey(userId, '');
  const bookKeys = new Set();
  for (let index = 0; index < localStorage.length; index += 1) {
    const key = localStorage.key(index);
    if (!key?.startsWith(prefix)) continue;
    const suffix = key.slice(prefix.length).match(SAVED_SUFFIX);
    if (suffix?.index > 0) bookKeys.add(key.slice(prefix.length, prefix.length + suffix.index));
  }
  return [...bookKeys].flatMap(bookKey => {
    const memos = readSavedMemos(memoStorageKey(userId, bookKey));
    return memos.length ? [{ bookKey, memos }] : [];
  });
}
