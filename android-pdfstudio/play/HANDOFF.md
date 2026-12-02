# Publishing PdfStudio through Google Play

The Android package is `com.trivedipos.pdfstudio`. Use the signed Android App Bundle for Play production. The Android app loads the shared PdfStudio editor, so coordinate the web release before a Play submission.

## Connect the accounts once

The Play Console owner must verify the PdfStudio entry, complete any initial app setup, and upload its first Android build there if this is a new app. Google does not allow the Publisher API to complete first-time app publishing or legal declarations. [Google Play publishing edits](https://developers.google.com/android-publisher/edits/)

Enable the Google Play Developer API in Google Cloud. Grant a dedicated service account production release access for PdfStudio in Play Console. Configure Workload Identity Federation to allow that account to be used by the repository's `.github/workflows/pdfstudio-play.yml` workflow on `main`. Set `PLAY_WORKLOAD_IDENTITY_PROVIDER` and `PLAY_PUBLISHER_SERVICE_ACCOUNT` as variables in the GitHub `google-play-production` environment. These are identifiers. Workload Identity Federation issues short-lived credentials for the upload. [Google Play API setup](https://developers.google.com/android-publisher/getting_started) [GitHub Actions authentication](https://github.com/google-github-actions/auth)

## Submit an approved release

Merge the tested Android candidate into main and deploy its shared editor. For an explicitly approved production submission, push `android-pdfstudio/play-release.json` to main with the successful candidate `runId`, its exact `candidateCommit`, the bundle's `versionCode`, and the English `notes`. The Android build must include the `PdfStudio-Play-candidate` artifact. The workflow checks the build, signature and version before submitting to production. A pending rollout or an older version stops the upload. Confirm Google's review and rollout status in Play Console after submission.

The AI scan branch currently has a signed candidate but Play account access and initial app status still need verification.
