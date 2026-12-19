// The portfolio "guest" link (/try). A guest is an ordinary row in `devices`, so every per-device feature (saved
// tracks, flags, the device gate) works for them unchanged. What marks them is this value in devices.invite_code.
// No real invite code can equal it: real codes are only letters and digits (see randomCode in engine/access.ts).
//
// Guests are kept out of every tester number in the admin dashboard, cannot create invite codes, are never asked to
// set a pass, and their searches never grow the library. The link only works while CRATE_GUEST_LINK=1 is in .env.
export const GUEST_MARK = "~guest";

/** A SQL condition, for queries over usage_events, that leaves guests' events out. The mark is a constant, not input. */
export const NOT_GUEST_EVENT = `device_id NOT IN (SELECT device_id FROM devices WHERE invite_code = '${GUEST_MARK}')`;

/** Only exactly "1" switches the link on, like the other CRATE_ switches that read "=== 1". */
export const guestLinkOn = () => process.env.CRATE_GUEST_LINK === "1";
