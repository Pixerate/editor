# [core/vector] Generation Calls Cost Money, So Retries Must Not Generate Twice

- **Issue / Symptom**: An agent that retried `generate_vector_art` after a timeout got two copies of the art (and two charges).
- **Root Cause**: Model calls are slow and paid for. A retry after a lost response is indistinguishable from a new request unless the caller says otherwise.
- **Solution / Workaround**: `generateVectorArt` and `regenerateVectorArt` require an `idempotencyKey`, remembered per controller. A repeat with the same key and input returns the first call's result, or joins it while it runs. The same key with other input is refused. A failed call forgets its key so it can be retried. UIs make a fresh key per click, and scripts that replay make one per run.
