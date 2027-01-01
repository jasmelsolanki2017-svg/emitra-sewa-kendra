# DOCX Auto Fill – first rollout

This folder adds a separate entry page for the Rural Marriage Registration form.

- The entry page selects the existing `marriage-rural` form inside the established form renderer.
- It uses the existing 10-page calibrated mapping and existing PDF download/print controls.
- The existing PDF Auto Fill implementation is not modified.
- The separate page is linked from `OFFLINEFORM.HTML`.

## Important implementation note
The supplied Word file is a DOCX source document, but the current production renderer's calibrated source is the repository PDF at `emitra-offline-form-fill/assets/Marriage-Certificate-rural.pdf`. This first rollout deliberately reuses that tested PDF mapping rather than attempting an unverified DOCX-to-PDF conversion that could change page breaks or Hindi font layout. The next stage for true DOCX template upload/fill requires adding template placeholders and a tested server-side DOCX renderer/converter.
