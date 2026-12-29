// Search in the database where big and small letters are the same. The database reads \ % and _ as "any letter".
// Without this, batch "LOT_1" was the same as batch "LOT-1", and its products went into the wrong batch.
const plainLetters = (s: string) => s.replace(/[\\%_]/g, "\\$&");

/** The whole text is the same. */
export const sameText = (s: string) => ({ equals: plainLetters(s), mode: "insensitive" as const });
/** The text is somewhere inside. */
export const hasText = (s = "") => ({ contains: plainLetters(s), mode: "insensitive" as const });
/** For our own SQL with LIKE. */
export const likeText = (s: string) => `%${plainLetters(s)}%`;
