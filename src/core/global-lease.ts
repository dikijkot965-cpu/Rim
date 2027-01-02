/**
 * Ownership-safe leases for legacy browser globals.
 *
 * Supports nested composition scopes and out-of-order disposal without
 * restoring a disposed handler or overwriting an unrelated later owner.
 */
export interface GlobalLeaseTarget {
  [key: string]: unknown;
}

interface Lease {
  readonly handler: unknown;
  readonly previous: unknown;
  readonly previousOwn: boolean;
  readonly parent: Lease | null;
  active: boolean;
}

const owners = new WeakMap<object, Map<string, Lease>>();

export function bindOwnedGlobal(
  target: GlobalLeaseTarget,
  key: string,
  handler: unknown
): () => void {
  let targetOwners = owners.get(target);
  if (!targetOwners) {
    targetOwners = new Map<string, Lease>();
    owners.set(target, targetOwners);
  }

  const registeredParent = targetOwners.get(key) || null;
  const parent = registeredParent?.active && target[key] === registeredParent.handler
    ? registeredParent
    : null;
  const lease: Lease = {
    handler,
    previous: target[key],
    previousOwn: Object.prototype.hasOwnProperty.call(target, key),
    parent,
    active: true
  };
  targetOwners.set(key, lease);
  target[key] = handler;

  return () => {
    if (!lease.active) return;
    lease.active = false;

    // Only the newest registered lease may restore the property. Comparing
    // values alone is insufficient when nested owners intentionally share a
    // primitive marker such as true.
    if (targetOwners?.get(key) !== lease) return;

    // A foreign owner replaced this handler. Preserve that replacement.
    if (target[key] !== handler) {
      targetOwners.delete(key);
      if (targetOwners.size === 0) owners.delete(target);
      return;
    }

    // Skip disposed ancestors, including ancestors disposed out of order.
    let cursor = lease.parent;
    let fallback = lease.previous;
    let fallbackOwn = lease.previousOwn;
    while (cursor) {
      fallback = cursor.previous;
      fallbackOwn = cursor.previousOwn;
      if (cursor.active) {
        fallback = cursor.handler;
        fallbackOwn = true;
        break;
      }
      cursor = cursor.parent;
    }

    if (fallback === undefined && !fallbackOwn) delete target[key];
    else target[key] = fallback;

    let activeParent = lease.parent;
    while (activeParent && !activeParent.active) activeParent = activeParent.parent;
    if (activeParent) targetOwners?.set(key, activeParent);
    else targetOwners?.delete(key);
    if (targetOwners?.size === 0) owners.delete(target);
  };
}
