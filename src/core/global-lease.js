const owners = /* @__PURE__ */ new WeakMap();
function bindOwnedGlobal(target, key, handler) {
  let targetOwners = owners.get(target);
  if (!targetOwners) {
    targetOwners = /* @__PURE__ */ new Map();
    owners.set(target, targetOwners);
  }
  const registeredParent = targetOwners.get(key) || null;
  const parent = registeredParent?.active && target[key] === registeredParent.handler ? registeredParent : null;
  const lease = {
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
    if (targetOwners?.get(key) !== lease) return;
    if (target[key] !== handler) {
      targetOwners.delete(key);
      if (targetOwners.size === 0) owners.delete(target);
      return;
    }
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
    if (fallback === void 0 && !fallbackOwn) delete target[key];
    else target[key] = fallback;
    let activeParent = lease.parent;
    while (activeParent && !activeParent.active) activeParent = activeParent.parent;
    if (activeParent) targetOwners?.set(key, activeParent);
    else targetOwners?.delete(key);
    if (targetOwners?.size === 0) owners.delete(target);
  };
}
export {
  bindOwnedGlobal
};
