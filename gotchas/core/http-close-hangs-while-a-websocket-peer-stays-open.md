# [core/bridge] `http.close()` Hangs While a WebSocket Peer Stays Open

- **Issue / Symptom**: Closing the tool bridge in tests hung until the test timed out.
- **Root Cause**: Upgraded sockets are no longer HTTP connections, so `server.closeAllConnections()` does not touch them, but `server.close()` still waits for them. A peer that never answers a close frame keeps the server open.
- **Solution / Workaround**: The bridge tracks every upgraded socket and destroys them on `close()`. A closed WebSocket is also destroyed one second after its close frame if the peer stays silent.
