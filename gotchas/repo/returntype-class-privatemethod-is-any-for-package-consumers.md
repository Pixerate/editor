# `ReturnType<Class['privateMethod']>` is `any` for package consumers

- **Issue / Symptom**: While adding elastic paint (#832), `controller.listElastic().elastic[0].path` typechecked inside `packages/core` but was `any` in `packages/react`, which failed `noImplicitAny` on a `.filter((_, i) => …)` callback.
- **Root Cause**: The return type pointed at a private method (`ReturnType<PaintEditorController['describeElastic']>`). Declaration files emit private members without their types (`private describeElastic;`), so in `dist/*.d.ts` that type turns into `any`.
- **Solution / Workaround**: Give public results a named, exported interface (`ElasticInfo`), never a type derived from a private member. `listInfections` and others still use the old pattern; switch them when you touch them.
