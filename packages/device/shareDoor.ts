// What the screens ask of a share beyond reading and writing it (ADR 0167): inviting, handing over, a stand-in. For one shared app and for a
// workspace alike (`id` is the app's, or a workspace's index app). device.ts fills `door` in; the types are the agreement between the two.
import type { Members } from "@utopia/runtime/session/session";

const DAY = 864e5;
export const INVITE_LIFE = DAY, OFFER_LIFE = 7 * DAY, REFUSE_FOR = 30 * DAY, SILENT = 30 * DAY;
/** A member as the owner signed it: offered the share until then, or named to take over if the owner's devices are lost. */
export type Person = Members[string];
/** Where a share stands besides its list of people. */
export type Standing = {
  /** the ask-first invite this device made and still listens to */ invite?: { link: string; until: number };
  /** the stand-in asked to take over; the owner may refuse until then. `ready`: it has, and this person may choose */ claim?: { by: string; until: number; ready?: true };
  /** two words stand against each other: who took over and when, and until this person chose nothing is sent */ both?: { name: string; at: number; /** one's own removed device handed it to them: what is known about that */ handed?: string };
  /** a member can't get further with the owner: its device needs a newer Utopia, it said nothing for `SILENT`, or the shared space is gone */ stuck?: "update" | "silent" | "gone";
  /** someone else took over while this device, the owner's, was away */ taken?: { by: string; name: string; at: number };
  /** this device's answer to the offer that ended or ends at `until` */ said?: { until: number; yes: boolean };
};
export type ShareDoor = {
  standing(id: string): Standing;
  /** A link that lets someone ask to join; it opens nothing by itself. */
  invite(id: string): Promise<{ link: string; until: number }>;
  uninvite(id: string): Promise<void>;
  /** Owner: offers the share to member `who`; null takes the offer back. */
  offer(id: string, who: string | null): Promise<void>;
  /** The member it was offered to: yes or no. The owner's device moves the share after a yes. */
  answer(id: string, yes: boolean): Promise<void>;
  /** Owner: names who may take over when the owner's devices are lost; null for nobody. */
  standIn(id: string, who: string | null): Promise<void>;
  /** The stand-in asks to take over. */
  takeOver(id: string): Promise<void>;
  /** An owner's device says no to that. */
  refuse(id: string): Promise<void>;
  /** Keeps the app here as its own copy and frees its id for the shared one. */
  setAside(app: string): void;
  /** A member goes with the new owner, or stays under the old list. */
  follow(id: string, yes: boolean): Promise<void>;
};
export const door = { standing: () => ({}) } as unknown as ShareDoor;
