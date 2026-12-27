// Server responses are authoritative; pending operations are replayed over the
// most recently confirmed snapshot. Serializing requests prevents older
// whole-list responses (and database document writes) from winning a race.
export function createOptimisticMutationQueue(initial, onChange = () => {}) {
  let confirmed = initial;
  let pending = [];
  let tail = Promise.resolve();

  const snapshot = () => pending.reduce((view, op) => op.apply(view), confirmed);
  const publish = () => onChange(snapshot(), [...pending], confirmed);
  const schedule = (work) => {
    const promise = tail.then(work, work);
    tail = promise.catch(() => {});
    return promise;
  };
  const setConfirmed = (value) => {
    confirmed = value;
    publish();
  };
  const refresh = (work) => schedule(async () => {
    const result = await work(confirmed);
    if (result !== undefined) setConfirmed(result);
    return result;
  });
  const enqueue = ({ apply, run, ...metadata }) => {
    const operation = { ...metadata, apply };
    pending = [...pending, operation];
    publish();
    operation.promise = schedule(async () => {
      try {
        const result = await run(confirmed);
        if (result !== undefined) confirmed = result;
        return result;
      } finally {
        // Success commits the server result; failure just drops this operation.
        // Neither outcome can erase a later optimistic edit.
        pending = pending.filter((op) => op !== operation);
        publish();
      }
    });
    return operation.promise;
  };
  return { snapshot, getPending: () => [...pending], setConfirmed, refresh, enqueue };
}
