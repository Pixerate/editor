# [swift] `NSLock.lock()` Is Unavailable in an `async` Function

- **Issue / Symptom**: The Swift document store's queue (`AsyncSerialQueue`) failed to build with "instance method 'lock' is unavailable from asynchronous contexts; Use async-safe scoped locking instead".
- **Root Cause**: Swift 6 marks `NSLock.lock()` / `unlock()` unavailable inside `async` functions, because a lock held across a suspension point can deadlock or be released on another thread.
- **Solution / Workaround**: Take and release the lock only in synchronous code: a plain helper method, or the closure of `withCheckedContinuation` (it runs synchronously), which decides whether to resume at once or queue the continuation. Never hold a lock across an `await`.
