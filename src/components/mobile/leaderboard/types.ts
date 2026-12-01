/** One person at the Friends' Table — a friend, or the viewer. */
export type Entry = { id: string; name: string; avatarUrl?: string; points: number };

/** A ranked position: `gap` is the points to the seat directly above (0 at №1). */
export type Seat = { entry: Entry; rank: number; gap: number; isYou: boolean };

/** What changed since the viewer last opened the table (see `memory.ts`). */
export type Movement = {
  /** Places climbed (positive) or dropped (negative), by entry id. */
  change: Map<string, number>;
  /** People who were not at the table last visit. */
  isNew: Set<string>;
  /** Plate Points earned since last visit, by entry id (only gains). */
  gained: Map<string, number>;
  /** Friends you overtook, highest first. */
  passed: Seat[];
  /** Friends who overtook you, highest first. */
  passedBy: Seat[];
};

/** Everything a seat needs from the board, passed down once. */
export type BoardCtx = {
  seats: Seat[];
  youSeat: Seat;
  /** Where a seat leads: their profile, or your own account. */
  hrefFor: (seat: Seat) => string;
  slotRef: (rank: number) => (el: HTMLElement | null) => void;
  moverRef: (id: string) => (el: HTMLElement | null) => void;
  movement: Movement | null;
  reduced: boolean;
  /** The viewer's climb animation has landed — time for sparks. */
  landed: boolean;
  /** Remove-a-friend controls, shown only while Manage is on. */
  manage: ManageCtx;
};

/** Manage mode: the per-seat Remove button and its confirm bubble (see `RemoveButton`). */
export type ManageCtx = {
  on: boolean;
  /** Whose confirm bubble is open — one at a time. */
  confirmingId: string | null;
  busyId: string | null;
  /** Remove tapped: opens that seat's bubble, or closes it if already open. */
  onAskRemove: (id: string) => void;
  /** The bubble's Remove: actually removes. */
  onConfirmRemove: (id: string) => void;
  onCancelConfirm: (id: string) => void;
};
