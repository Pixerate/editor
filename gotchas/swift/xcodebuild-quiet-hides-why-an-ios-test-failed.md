# [swift] `xcodebuild -quiet` Hides Why an iOS Test Failed
- **Issue / Symptom**: A failing iOS simulator job only listed `Failing tests: MarkdownSpecTests.testParseTimeGrowth()`, with no assertion message, so a flaky timing check could not be told from a real slowdown.
- **Root Cause**: `-quiet` drops the test output, assertion messages included, and leaves only the summary.
- **Solution / Workaround**: The job passes `-resultBundlePath`, and on failure prints each failure's test and message with `xcrun xcresulttool get test-results summary` (also as `::error` annotations) and uploads the bundle as the `ios-xcresult` artifact. Keep `-quiet`; read the failure step or the artifact.
