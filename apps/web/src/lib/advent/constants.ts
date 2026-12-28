/** Passcode guesses she gets per door (matches advent_take_passcode_attempt). */
export const MAX_PASSCODE_ATTEMPTS = 25;

/**
 * Whether the calendar is running this season. When false, the recipient gets a
 * 404 and nobody sees the header link; admins can still open and edit it.
 * Set to true (and deploy) to bring it back.
 */
export const ADVENT_IN_SEASON: boolean = false;
