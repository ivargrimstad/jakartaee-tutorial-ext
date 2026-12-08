# Jakarta EE Tutorial for VS Code

Read the [Jakarta EE Tutorial](https://jakarta.ee/learn/docs/jakartaee-tutorial/current/) and work with its examples without leaving your editor.

## Features

### Read the tutorial beside your code

The **Jakarta EE Tutorial** view in the Activity Bar holds the full table of contents: the Core Profile, Web Profile and Platform parts, every chapter and every section.

Click a chapter or section to open it in a reader tab that follows your color theme:

- Java, XML, shell and other code samples are syntax highlighted and have a **Copy** button (callout markers are left out of the copied code).
- Links between chapters open in the same tab. Links to other sites open in your browser.
- **Back** and **Forward** are in the editor toolbar, on <kbd>Alt</kbd>+<kbd>←</kbd> / <kbd>Alt</kbd>+<kbd>→</kbd> and on your mouse's back and forward buttons.
- **Previous** and **Next** links at the bottom of each page follow the order of the table of contents.
- Find text on the page with <kbd>Ctrl</kbd>/<kbd>Cmd</kbd>+<kbd>F</kbd>.
- **Open in Browser** and **Edit This Page on GitHub** are one click away.
- The reader tab is restored when VS Code restarts.

### Jump to any topic

**Jakarta EE: Go to Tutorial Topic...** searches the titles of every chapter and section.

### Work with the examples

The **Examples** view lists the tutorial examples from [eclipse-ee4j/jakartaee-examples](https://github.com/eclipse-ee4j/jakartaee-examples), grouped by technology.

- **Clone Tutorial Examples** clones the repository to a folder you choose. **Use Existing Examples Clone** points the extension at a clone you already have. A workspace folder that is a clone is detected automatically.
- Right-click an example to open it in a new window, add it to the workspace, build it with Maven in a terminal, or browse it on GitHub.

### Get started walkthrough

**Help › Welcome › Get Started with the Jakarta EE Tutorial** walks you through the tools you need (a JDK, Maven and a Jakarta EE runtime such as Eclipse GlassFish), getting the examples and finding your way around the tutorial.

## Commands

| Command | Description |
| --- | --- |
| Jakarta EE: Open Tutorial | Opens the tutorial's landing page. |
| Jakarta EE: Go to Tutorial Topic... | Searches chapters and sections by title. |
| Jakarta EE: Refresh Table of Contents | Reloads the table of contents from the published tutorial. |
| Jakarta EE: Clone Tutorial Examples... | Clones the examples repository. |
| Jakarta EE: Use Existing Examples Clone... | Uses a clone of the examples that is already on your machine. |
| Jakarta EE: Check Java and Maven Versions | Runs `java -version` and `mvn -version` in a terminal. |
| Jakarta EE: Create a New Jakarta EE Project (Eclipse Starter) | Opens [start.jakarta.ee](https://start.jakarta.ee/). |

## Settings

| Setting | Default | Description |
| --- | --- | --- |
| `jakartaee.tutorial.openPagesIn` | `editor` | Open pages in a reader tab (`editor`) or in your web browser (`browser`). |
| `jakartaee.tutorial.baseUrl` | `https://jakarta.ee/learn/docs/jakartaee-tutorial/current/` | Where the tutorial is published. Change it to read another version, then run **Refresh Table of Contents**. |
| `jakartaee.tutorial.examplesRepository` | `https://github.com/eclipse-ee4j/jakartaee-examples` | Repository of the examples. |
| `jakartaee.tutorial.examplesBranch` | `main` | Branch of the examples repository. |
| `jakartaee.tutorial.examplesPath` | | Local clone of the examples. Set by the clone commands. |
| `jakartaee.tutorial.mavenGoals` | `clean install` | Goals run by **Build Example with Maven**. |

## Requirements

- An internet connection to read pages. The table of contents and the list of examples ship with the extension, so they work offline.
- Git, to clone the examples.
- A JDK and Apache Maven, to build the examples.

## Privacy

The extension downloads tutorial pages, and the images they show, from the configured `baseUrl`. Cloning the examples contacts the examples repository. The extension collects no telemetry.

## Contributing

```sh
npm install
npm run build      # bundle into dist/
npm run check      # type check and unit tests
npm run package    # create the .vsix
```

Press <kbd>F5</kbd> in VS Code to start an Extension Development Host with the extension loaded.

The table of contents and the examples catalog in `resources/` are generated from the published tutorial and the examples repository. Regenerate them when the tutorial changes:

```sh
npm run generate-data             # both files
npm run generate-data -- --only toc
```

### Releasing

1. Update `version` in `package.json` and add an entry to `CHANGELOG.md`.
2. Commit, then tag and push: `git tag v0.1.0 && git push --tags`.
3. The **Release** workflow publishes the extension to [Open VSX](https://open-vsx.org/namespace/jakartaee) under the `jakartaee` namespace. It needs an `OVSX_PAT` repository secret holding an Open VSX access token of a member of that namespace.

To publish by hand: `npx ovsx publish -p <token>`.

## License

[Eclipse Public License 2.0](LICENSE.md). The tutorial content shown in the reader is published by the [Jakarta EE Tutorial](https://github.com/jakartaee/jakartaee-tutorial) project under its own license.
