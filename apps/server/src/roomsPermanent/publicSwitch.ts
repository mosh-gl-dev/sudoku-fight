import { eq } from 'drizzle-orm';

import type { Db } from '../db';
import { serverSettings } from '../db/schema';

/**
 * The public rooms' switch `rooms.public` (rooms spec §10.1, §10.6, §16.5) [R49] (stage 20, DEC-1, DEC-3): on or off
 * at run time, from the admin site, with no restart. Modelled on the stealth bot's switch (src/stealth/switch.ts):
 * - A row of server_settings (key ROOMS_PUBLIC_SETTING, value `{ "enabled": true|false }`) when an admin turned it;
 *   no row: the server's default, ROOMS_PUBLIC_DEFAULT (`on` unless set to `off`: D201, Moshe 29.11.2026; the admin
 *   site's switch is how a server turns it off).
 * - isOn() is synchronous (every list request, every entry, every /health): the value read from the database is
 *   used for `ttlMs` (2 s) and read again in the background once older; set() (the admin route, in this process)
 *   takes effect at once. A read that fails keeps the last value (the default until one succeeds) and is logged.
 * - onChange(listener): told whenever the value this process uses changes (a set(), or a read that found another
 *   value), so the rooms can follow at once: off makes every live public session private (its row keeps the
 *   choice), on brings the stored choice back (RoomsService.publicSwitchChanged).
 */

/** server_settings.key of the switch. */
export const ROOMS_PUBLIC_SETTING = 'rooms_public';

/** How long a value read from the database is used before it is read again (ms). */
export const ROOMS_PUBLIC_SWITCH_TTL_MS = 2000;

export interface RoomsPublicSwitchRecord {
  enabled: boolean;
  /** Epoch ms. */
  updatedAt: number;
  /** The admin's address (server_settings.updated_by), or null. */
  updatedBy: string | null;
}

export interface RoomsPublicSwitchStore {
  /** The stored switch, or null when it was never set (the default). */
  read(): Promise<RoomsPublicSwitchRecord | null>;
  write(record: RoomsPublicSwitchRecord): Promise<void>;
}

/** The switch as the admin site shows it (protocol AdminRoomsPublicSwitch). */
export interface RoomsPublicSwitchState {
  on: boolean;
  defaultOn: boolean;
  updatedAt: number | null;
  updatedBy: string | null;
}

export interface RoomsPublicSwitchOptions {
  /** ROOMS_PUBLIC_DEFAULT: the value while no admin turned it. */
  defaultOn: boolean;
  store: RoomsPublicSwitchStore;
  now: () => number;
  log: { error(message: string, error?: unknown): void };
  ttlMs?: number;
}

export class RoomsPublicSwitch {
  readonly defaultOn: boolean;
  private readonly store: RoomsPublicSwitchStore;
  private readonly now: () => number;
  private readonly log: RoomsPublicSwitchOptions['log'];
  private readonly ttlMs: number;
  private record: RoomsPublicSwitchRecord | null = null;
  private readAt: number | null = null;
  private reading: Promise<RoomsPublicSwitchRecord | null> | null = null;
  private version = 0;
  private readonly listeners = new Set<(on: boolean) => void>();
  /** The value the listeners last heard (they hear changes only). */
  private told: boolean;

  constructor(o: RoomsPublicSwitchOptions) {
    this.defaultOn = o.defaultOn;
    this.store = o.store;
    this.now = o.now;
    this.log = o.log;
    this.ttlMs = o.ttlMs ?? ROOMS_PUBLIC_SWITCH_TTL_MS;
    this.told = o.defaultOn;
  }

  /** On now (synchronous); an old value is read again in the background. */
  isOn(): boolean {
    if (this.readAt === null || this.now() - this.readAt >= this.ttlMs)
      void this.load().catch(() => undefined);
    return this.value();
  }

  /** Reads the stored switch now (the admin site's GET, and once at start). */
  async state(): Promise<RoomsPublicSwitchState> {
    await this.load();
    return this.describe();
  }

  /** Turns it (the admin site's PUT): effective at once in this process, and told to the listeners. */
  async set(on: boolean, by: string | null): Promise<RoomsPublicSwitchState> {
    const record: RoomsPublicSwitchRecord = { enabled: on, updatedAt: this.now(), updatedBy: by };
    await this.store.write(record);
    this.version++;
    this.record = record;
    this.readAt = this.now();
    this.tell();
    return this.describe();
  }

  /** Listen to changes of the value; returns the unsubscribe. */
  onChange(listener: (on: boolean) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private value(): boolean {
    return this.record === null ? this.defaultOn : this.record.enabled;
  }

  private describe(): RoomsPublicSwitchState {
    return {
      on: this.value(),
      defaultOn: this.defaultOn,
      updatedAt: this.record?.updatedAt ?? null,
      updatedBy: this.record?.updatedBy ?? null,
    };
  }

  private tell(): void {
    const on = this.value();
    if (on === this.told) return;
    this.told = on;
    for (const listener of [...this.listeners]) {
      try {
        listener(on);
      } catch (error) {
        this.log.error('[rooms] a listener of the public rooms switch failed', error);
      }
    }
  }

  private load(): Promise<RoomsPublicSwitchRecord | null> {
    if (this.reading) return this.reading;
    const version = this.version;
    const reading = this.store
      .read()
      .then(
        (record) => {
          if (this.version === version) this.record = record;
          this.tell();
          return this.record;
        },
        (error: unknown) => {
          this.log.error('[rooms] the public rooms switch could not be read; keeping the last value', error);
          return this.record;
        },
      )
      .finally(() => {
        this.readAt = this.now();
        this.reading = null;
      });
    this.reading = reading;
    return reading;
  }
}

/** The switch in server_settings: one row, `{ "enabled": … }`. */
export function dbRoomsPublicSwitchStore(db: Db | (() => Db)): RoomsPublicSwitchStore {
  const database = typeof db === 'function' ? db : () => db;
  return {
    async read() {
      const [row] = await database()
        .select({
          value: serverSettings.value,
          updatedAt: serverSettings.updatedAt,
          updatedBy: serverSettings.updatedBy,
        })
        .from(serverSettings)
        .where(eq(serverSettings.key, ROOMS_PUBLIC_SETTING));
      if (row === undefined) return null;
      const value = row.value as { enabled?: unknown } | null;
      return {
        enabled: typeof value === 'object' && value !== null && value.enabled === true,
        updatedAt: row.updatedAt.getTime(),
        updatedBy: row.updatedBy,
      };
    },
    async write({ enabled, updatedAt, updatedBy }) {
      const at = new Date(updatedAt);
      await database()
        .insert(serverSettings)
        .values({ key: ROOMS_PUBLIC_SETTING, value: { enabled }, updatedAt: at, updatedBy })
        .onConflictDoUpdate({
          target: serverSettings.key,
          set: { value: { enabled }, updatedAt: at, updatedBy },
        });
    },
  };
}

/** A switch that is always `on` (tests, and a service built without one: the default of each test). */
export function fixedRoomsPublicSwitch(on: boolean): Pick<RoomsPublicSwitch, 'isOn' | 'onChange'> {
  return { isOn: () => on, onChange: () => () => undefined };
}
