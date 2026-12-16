# [core/vector] Connector Anchors Are Overwritten After Every Edit

- **Issue / Symptom**: Moving a glued connector's anchors, or setting its subpaths through `updateNode`, appeared to do nothing.
- **Root Cause**: `rerouteVectorConnectors` runs in the controller's `refreshed`, after every edit (and after the constraint solve). It writes each glued connector's geometry again from its ends' sites. Only a free end keeps its stored point.
- **Solution / Workaround**: To reshape a connector, change its `route`, `radius` or `gap`, or unglue the end (`setConnector({ end: null })`); the end then stays where it is. The method is `addConnector`, not `connect`, because `connect()` is the controller's private history subscription.
