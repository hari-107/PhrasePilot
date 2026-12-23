# PhrasePilot

PhrasePilot is an open-source extension that suggests English words and phrases as you type in Chrome, Brave and Edge. It runs offline and learns repeated phrases on your device. Type `Can you please ch` and press **Tab** to complete `Can you please check and let me know`.

[Download the extension](https://github.com/hari-107/PhrasePilot/releases/latest) · [Desktop roadmap](#desktop-roadmap) · [Contribute](#contributing) · [MIT license](LICENSE)

## Install in Brave, Chrome or Edge

1. Open the [latest release](https://github.com/hari-107/PhrasePilot/releases/latest). Under **Assets**, download the versioned extension ZIP, such as `phrasepilot-0.1.2.zip`, and extract it to a folder you plan to keep.
2. Open `brave://extensions`, `chrome://extensions` or `edge://extensions`.
3. Turn on **Developer mode**, click **Load unpacked** and select the extracted folder containing `manifest.json`.
4. The practice page opens on first install. Pin PhrasePilot from the browser's extensions menu for easy access.
5. Open the PhrasePilot popup and choose **Enable on all sites** to approve access once for HTTP and HTTPS websites, or **Enable on this site** to approve only the current site. Refresh any already-open tabs where you want suggestions.

Use **Disable on this site** to skip a site while keeping all-site access enabled. **Disable all-site access** takes you back to the individual sites you previously approved. Both controls are in the PhrasePilot popup.

## Try it

- Type `proj` for word completion, `I will get back to you ` for next words or `Can you please ch` for a longer suggestion.
- Press **Tab** to accept the highlighted option, **↑** or **↓** to cycle, or **Esc** to dismiss. Click a suggestion to accept it directly. With no suggestion showing, Tab behaves normally.
- In Practice, type `meet at the library` followed by a space. Clear text and repeat, then try `meet at `. PhrasePilot should suggest **the library**. The pad shares the installed extension's dictionary. Clearing text only clears the editor.
- Open **Practice & dictionary → Dictionary** to save a phrase immediately, remove individual entries or clear learned data. Saved entries survive a learned-data reset. Remove them separately if you want to delete everything.
- Opening `dist/practice.html` directly in a browser supporting IndexedDB for local files provides a separate preview. Its data stays separate from the extension.

## Privacy and scope

No websites are enabled initially. The popup requests optional browser host permission for the current site or all HTTP and HTTPS sites, depending on your choice. The browser's activeTab permission identifies the current site when you click the toolbar icon. The scripting permission runs the typing helper on enabled sites. There is no incognito mode, analytics, remote inference, Google integration or cloud sync.

The helper checks the active field, uses the preceding 200 characters at most for predictions and sends requests to the local extension worker. With learning on, words you type and overlapping phrases of up to eight words are stored in IndexedDB along with counts and last-use times. They become eligible for predictions after two uses. The model keeps up to 5,000 learned entries and 500 manually saved entries. Removing one entry does not erase other phrases containing it. Learned and saved data can appear as suggestions across enabled sites. Disabling access or pausing learning leaves existing data intact.

PhrasePilot skips suggestions and learning in recognized credential, payment, email address, recipient and search fields. It also skips known search sites, including Google Search, Bing, DuckDuckGo and Brave Search. Fields that turn off browser autofill can still use suggestions. Detection depends on how a page marks its fields. Turn off **Learn as I type** to use existing predictions without saving new words, or pause PhrasePilot entirely. Browser profile storage is local and has no additional encryption by PhrasePilot.

Supported editors include standard text inputs, textareas and many basic contenteditable fields in the main page. Sites can opt a field out with `data-kanga-ignore`. Custom editors, frames, shadow DOM, right-to-left text and sites with competing keyboard shortcuts may not work. Browser-internal pages, the address bar and desktop apps are outside this version's scope.

## Desktop roadmap

PhrasePilot currently runs in the browser. The next goal is to bring offline typing suggestions to desktop apps on **Windows, macOS and Linux**. We want you to be able to save a phrase in your browser and use it later in a desktop email client, chat app or text editor.

- Integrate with each operating system's text input features and test suggestions in native apps.
- Share a local dictionary between the browser extension and desktop app on the same computer.
- Let users choose which apps can suggest or learn phrases, and skip sensitive fields.

[Request desktop app support](https://github.com/hari-107/PhrasePilot/issues/new). Tell us which operating system and app you use and where you'd like suggestions to appear.

## Contributing

We welcome bug reports, documentation fixes, code and testing on different operating systems.

- **Report a bug.** [Open an issue](https://github.com/hari-107/PhrasePilot/issues/new) with your browser, operating system, steps to reproduce and expected behavior. Use sample text and remove private details from screenshots.
- **Improve suggestions.** Share a sample phrase, what you typed and which completion you expected. A regression test in `test/engine.test.mjs` is a good first contribution.
- **Work on desktop support.** Describe the app and platform you want to support in an issue so contributors can coordinate testing.

### Build from source and submit a change

1. [Fork PhrasePilot](https://github.com/hari-107/PhrasePilot/fork), clone your fork and create a branch for your change.
2. Use Node.js 24.15+ or 26 with npm. From the repository root, run

   ```sh
   npm ci
   npm run build
   ```

3. Follow the [installation steps](#install-in-brave-chrome-or-edge) from step 2 and load the generated `dist/` folder. After making changes, run `npm test` to type-check, rebuild and run the automated tests. Reload the extension and refresh the tabs you're testing.
4. Push your branch and [open a pull request](https://github.com/hari-107/PhrasePilot/compare) against `main`. Describe the change, link any related issue and include the checks you ran.

### Development notes

The tests run the built JavaScript with jsdom and simulated extension and persistence APIs. For a browser check, load the build in a fresh profile, try the examples above, refresh a permitted site, revoke access and check that typing no longer triggers suggestions.

- `src/engine.ts` ranks matching vocabulary, starter phrases and personal entries by context, frequency and recency. The starter vocabulary mixes hand-selected words with individually counted words from English system UI messages, filtered for spelling. The phrase list is in `src/starters.txt`.
- `src/store.ts` serializes local dictionary changes. `src/worker.ts` manages site permissions and handles requests.
- `src/typing.ts` handles editor events, caret positioning and accepting suggestions. The popup and practice page use the same extension worker.

To repackage a build on Linux, run `(cd dist && zip -qr ../phrasepilot.zip .)` with a fresh output filename.

## License

PhrasePilot is available under the [MIT License](LICENSE). You can use, modify and distribute it, including commercially, as long as you include the copyright and license notices in copies or substantial portions of the software.

The bundled Inter font has its own SIL Open Font License in `dist/fonts/LICENSE`.
