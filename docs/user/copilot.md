# GitHub Copilot

The Copilot item in the status bar turns on the Chat view (Ctrl+Alt+I). Chat
is off by default because VS Code's chat code makes the page about a second
slower to start on a low-end computer. It answers with GitHub Copilot, on the
user's own Copilot plan, and uses the same GitHub sign-in as git and `gh`. The
Copilot status item then shows the plan and its premium request usage.

In Agent mode Copilot reads, creates, edits and deletes project files, and
runs commands such as `./gradlew build` in a terminal named Copilot. It asks
before it runs a command or deletes a file. Ask mode only reads the project.
GitHub serves only its older models (GPT-4o, GPT-4o mini, GPT 3.5 Turbo) to
OAuth apps it has not approved for Copilot, so those are what the model picker
lists.

Copilot chat uses GitHub endpoints that are not a public API, so it may stop working without notice.

