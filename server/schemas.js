// Strict validation of everything that comes from a browser.
// Any payload that does not match is rejected before it reaches the room logic.
import { z } from 'zod';
import { THEMES, PHASES, REACTIONS, AVATARS, AVATAR_COLORS } from '../shared/themes.js';
import { LANGS } from '../shared/i18n.js';

export const LIMITS = {
  nameLength: 24,
  ticketLength: 280,
  actionLength: 300,
  ticketsPerPerson: 40,
  actions: 100,
  participants: 30,
  rooms: 20,
  avatarBytes: 150_000, // base64 data URL length
  screenshotBytes: 8 * 1024 * 1024,
  screenshotsPerRoom: 40,
};

// Text: trims, removes control characters, enforces a max length.
const text = (max) =>
  z
    .string()
    .max(max * 4)
    .transform((s) => s.replace(/[\u0000-\u001f\u007f​-‏‪-‮⁦-⁩]/g, ' ').trim().slice(0, max))
    .pipe(z.string().min(1));

const id = z.string().regex(/^[A-Za-z0-9_-]{1,32}$/);
const roomCode = z.string().regex(/^[A-Z0-9]{6}$/);

const avatar = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('emoji'),
    emoji: z.enum(AVATARS),
    color: z.enum(AVATAR_COLORS),
  }),
  z.object({
    kind: z.literal('image'),
    // Raster images only: an SVG could carry scripts.
    data: z
      .string()
      .max(LIMITS.avatarBytes)
      .regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/),
  }),
]);

const profile = { name: text(LIMITS.nameLength), avatar };

export const createSchema = z.object({
  ...profile,
  theme: z.enum(Object.keys(THEMES)),
});

export const joinSchema = z.object({
  ...profile,
  code: roomCode,
  pid: id.optional(),
  secret: z.string().regex(/^[a-f0-9]{48}$/).optional(),
});

export const resumeSchema = z.object({
  code: roomCode,
  pid: id,
  secret: z.string().regex(/^[a-f0-9]{48}$/),
});

const zoneIds = [...new Set(Object.values(THEMES).flatMap((t) => t.zones.map((zn) => zn.id)))];
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const commandSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('profile.update'), ...profile }),
  z.object({ type: z.literal('phase.set'), phase: z.enum(PHASES.map((p) => p.id)) }),
  z.object({ type: z.literal('timer.start'), seconds: z.number().int().min(10).max(3600) }),
  z.object({ type: z.literal('timer.stop') }),
  z.object({ type: z.literal('word.start'), length: z.number().int().min(5).max(8).nullable(), lang: z.enum(LANGS).optional() }),
  z.object({ type: z.literal('word.guess'), word: z.string().max(40) }),
  z.object({ type: z.literal('word.end') }),
  z.object({ type: z.literal('icebreaker.set'), game: z.enum(['words', 'arena']) }),
  z.object({ type: z.literal('arena.start'), minutes: z.union([z.literal(1), z.literal(2), z.literal(5), z.literal(10), z.literal(15)]) }),
  z.object({ type: z.literal('arena.stop') }),
  z.object({ type: z.literal('ticket.add'), zone: z.enum(zoneIds), text: text(LIMITS.ticketLength) }),
  z.object({ type: z.literal('ticket.update'), id, zone: z.enum(zoneIds).optional(), text: text(LIMITS.ticketLength).optional() }),
  z.object({ type: z.literal('ticket.delete'), id }),
  z.object({ type: z.literal('ticket.move'), id, x: z.number().finite().min(-5000).max(10000), y: z.number().finite().min(-5000).max(10000) }),
  z.object({ type: z.literal('group.rename'), id, name: text(80).nullable() }),
  z.object({ type: z.literal('expo.spin') }),
  z.object({ type: z.literal('expo.reset') }),
  z.object({ type: z.literal('react.toggle'), ticketId: id, reaction: z.enum(REACTIONS.map((r) => r.id)) }),
  z.object({ type: z.literal('group.merge'), sourceId: id, targetId: id }),
  z.object({ type: z.literal('group.split'), ticketId: id }),
  z.object({
    type: z.literal('action.add'),
    text: text(LIMITS.actionLength),
    ownerId: id.nullable(),
    due: isoDate.nullable(),
    ticketId: id.nullable(),
  }),
  z.object({
    type: z.literal('action.update'),
    id,
    text: text(LIMITS.actionLength),
    ownerId: id.nullable(),
    due: isoDate.nullable(),
    ticketId: id.nullable(),
  }),
  z.object({ type: z.literal('action.delete'), id }),
  z.object({ type: z.literal('next.spin') }),
  z.object({ type: z.literal('participant.kick'), pid: id }),
]);

// Arena keyboard state, sent many times per second (no ack, own throttle).
// `ma`: mouse aim angle (radians), present while the player aims with the mouse.
export const arenaInputSchema = z.object({ u: z.boolean(), d: z.boolean(), l: z.boolean(), r: z.boolean(), f: z.boolean(), a: z.boolean(), ma: z.number().finite().min(-7).max(7).optional() }).strict();
