# [core/image-editor/selection] A Selection Job in a Worker Can't Be Interrupted, Only Ended

- **Issue / Symptom**: Cancelling a long selection (Select Subject on a large image) did nothing until it had finished.
- **Root Cause**: The segmentations are synchronous. A worker handles one message at a time, so a "cancel" message waits until the running job returns.
- **Solution / Workaround**: `SelectionWorkerClient` cancels by terminating the worker and rejecting its pending jobs with an `AbortError`. The next job starts a fresh worker from the factory and sends the pixels again, because the new worker has none of the old one's cached images. That is why `setSelectionWorker` takes a factory, not a `Worker`. On the page, without a worker, a job can't be stopped part-way: the signal is checked before and after it, and an aborted job's result is discarded.
