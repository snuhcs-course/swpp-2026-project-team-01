# Tasks

- [x] 1. Add shared introduction, explicit language parsing and durable conversation-start gate.
- [x] 2. Gate linking, Google return, analysis prompts and first inbound host messages; honor the chosen language in setup.
- [x] 3. Add regression coverage for introduction order, language selection, analysis and Google-return gating, and preserve existing conversations.
- [x] 4. Run relevant checks and regenerate Korean review translations.

Validation: new language/gate/routing plus setup-instruction tests passed (51 tests); full unit run passed 2,072 of 2,073 tests, with the sole localhost EPERM failure passing on a permission-enabled rerun (4 tests). Typecheck and lint passed with pre-existing warnings. The integration regression was attempted but blocked before application assertions by missing Docker/Podman. Real messenger delivery and paid-model judgment remain untested.
