/** Subscribe before requesting data; clean up even if registration resolves after unmount. */
export function connectFloatingSnapshots(register: () => Promise<() => void>, request: () => Promise<void>, onError: (error: unknown) => void): () => void {
  let active = true;
  let unlisten: (() => void) | undefined;
  void register().then(handler => {
    if (!active) { handler(); return; }
    unlisten = handler;
    return request();
  }).catch(error => { if (active) onError(error); });
  return () => { active = false; unlisten?.(); };
}
/** A slow initial query cannot overwrite a newer native visibility event. */
export function floatingVisibilityGate(set: (expanded: boolean) => void) {
  let active = true, receivedEvent = false;
  return {
    event(expanded: boolean) { if (active) { receivedEvent = true; set(expanded); } },
    initial(expanded: boolean) { if (active && !receivedEvent) set(expanded); },
    dispose() { active = false; }
  };
}
