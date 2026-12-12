# over9000 tools in Utopia: coverage

Every tool below is our own TypeScript, runs on the device (phone, web, iOS) with no API, no server and no network, and is its own Utopia app in Discover. Each has tests that check known-correct output (published test vectors where they exist), and the harness also runs every tool through its generated app.

**1132 of 1221 catalogue tools implemented (93%)**, 89 skipped with a reason. The source catalogues overlap, so 17 near-duplicates are folded into a richer tool that covers them: **1115 tools** appear in Utopia.

| Group | Catalogue | Implemented | Skipped |
|---|---:|---:|---:|
| Text & business | 116 | 115 | 1 |
| Data formats | 104 | 104 | 0 |
| CyberChef A–F | 159 | 150 | 9 |
| CyberChef G–P | 151 | 146 | 5 |
| CyberChef Q–Z | 167 | 163 | 4 |
| Dev, util, security, design | 193 | 174 | 19 |
| Images | 127 | 117 | 10 |
| PDF | 75 | 71 | 4 |
| Files, audio, video | 129 | 92 | 37 |
| **Total** | **1221** | **1132** | **89** |

Libraries used: `@cantoo/pdf-lib` (PDF edit and passwords), `sm-crypto` (SM3), `fflate` (zip/deflate), `@noble/hashes`, `@noble/ciphers`, `@noble/curves` (standard crypto primitives), `date-fns`. Everything else (codecs, parsers, ciphers, engines) is written here.

## Skipped, and why

### Text & business

- **Translate supplied text** (`translate-supplied-text`): Real translation needs a trained translation model or large bilingual dictionaries; neither can be hand-written as a small on-device tool. Pseudo-localisation and string-file export live in localize-interface-copy.

### CyberChef A–F

- **Automated Validation Test Op** (`automated-validation-test-op`): CyberChef's internal test fixture; it has no user-facing behaviour to implement.
- **Browser Info** (`browser-info`): Reports the live browser or device environment instead of turning input into output; the OS's own device and settings screens cover it.
- **Camera Recorder** (`camera-recorder`): Needs live camera capture and video encoding through native media APIs; it is not an input-to-output tool.
- **Chronometer** (`chronometer`): A live stopwatch that ticks in real time; a run-once tool cannot do that (date-time-delta and eta-calculator cover time arithmetic).
- **Comment** (`comment`): Recipe annotation in CyberChef; it does no computation, so there is nothing for a standalone tool to do.
- **Conditional Jump** (`conditional-jump`): Recipe control flow (jumps between steps of a CyberChef recipe); it means nothing outside a recipe runner.
- **Device Information** (`device-information`): Reports live hardware and OS state through native APIs instead of turning input into output; the OS's own device and settings screens cover it.
- **DNSOver HTTPS** (`dnsover-https`): Needs to send DNS queries to a remote resolver over the network.
- **Fork** (`fork`): Recipe control flow (runs the rest of a CyberChef recipe on each part of the input); it means nothing outside a recipe runner.

### CyberChef G–P

- **HTTP Client** (`http-client`): Sends live HTTP requests to arbitrary servers; tools must work offline with no network access.
- **HTTPRequest** (`httprequest`): Fetches a URL over the network; tools must work offline with no network access.
- **Jump** (`jump`): CyberChef recipe flow control (jump to a label); it has no meaning as a standalone tool.
- **Label** (`label`): CyberChef recipe flow control (marks a jump target); it has no meaning as a standalone tool.
- **Merge** (`merge`): CyberChef recipe flow control (ends a Fork branch); it has no meaning as a standalone tool.

### CyberChef Q–Z

- **Return** (`return`): CyberChef recipe flow control (stop running the rest of a recipe); a single standalone tool has no recipe to stop, so there is no behaviour to implement.
- **Show On Map** (`show-on-map`): Plots coordinates on an online slippy map; it needs map tiles fetched from a tile server, which an offline phone tool can't provide.
- **Snefru** (`snefru`): Snefru's eight 256-word S-boxes come from the RAND 'Million Random Digits' tables; they can't be derived and we don't have a trustworthy copy to write in by hand.
- **Subsection** (`subsection`): CyberChef recipe flow control (run the following operations only on regex-matched parts of the input); meaningless without a recipe of follow-on operations.

### Dev, util, security, design

- **Installed Font Families** (`design.font-list`): Needs the list of installed system fonts; apps can't enumerate them on iOS/Android or the web.
- **Lint GitHub Actions Workflow** (`dev.actionlint`): Needs actionlint's full GitHub Actions schema, expression type checker and embedded ShellCheck: an engine, not a phone tool.
- **Structural Code Search** (`dev.ast-grep`): Needs tree-sitter grammars for every language to match AST patterns.
- **Check Web Links** (`dev.check-links`): Makes HTTP requests to every link (network). The offline variant dev.check-links-offline is implemented.
- **GitHub Issues** (`dev.gh-issues`): GitHub API call (network, auth).
- **GitHub Pull Requests** (`dev.gh-prs`): GitHub API call (network, auth).
- **GitHub Releases** (`dev.gh-releases`): GitHub API call (network, auth).
- **GitHub Repo Info** (`dev.gh-repo`): GitHub API call (network, auth).
- **Git Blame** (`dev.git-blame`): Needs a live git checkout (object store, packfiles, history walk) on disk.
- **Git Branches** (`dev.git-branches`): Needs a live git checkout on disk.
- **Git Contributors** (`dev.git-contributors`): Needs a live git checkout on disk.
- **Git Current Commit** (`dev.git-head`): Needs a live git checkout on disk.
- **Git Log** (`dev.git-log`): Needs a live git checkout on disk.
- **Git Commit Summary** (`dev.git-show`): Needs a live git checkout on disk.
- **Git Tags** (`dev.git-tags`): Needs a live git checkout on disk.
- **Format Go** (`dev.gofmt`): Needs the Go parser and printer (go/ast, go/printer) to format faithfully.
- **Python Format Diff** (`dev.python-format-diff`): Needs a full Python parser and the black/ruff formatter to produce faithful output.
- **Lint Python** (`dev.python-lint`): Needs Ruff's Python parser and its hundreds of lint rules.
- **Lint Shell Script** (`dev.shellcheck`): Needs ShellCheck's shell parser and analysis engine (hundreds of checks).

### Images

- **Decode AVIF** (`image.avif-decode`): Needs a full AV1 video decoder (tens of thousands of lines); use the phone's native image decoder instead.
- **Encode AVIF** (`image.avif-encode`): Needs a full AV1 encoder; far too heavy to run in JS on a phone.
- **Remove Background (subject cutout)** (`image.cutout`): Subject cut-out needs a segmentation ML model (or Apple Vision). remove-background / image.chroma-key cover colour-keyed backgrounds.
- **Decode HEIC/HEIF** (`image.heic-decode`): Needs an HEVC (H.265) decoder: huge and patent-encumbered; the phone's native decoder does this. image.heic-info reads the container.
- **Encode HEIC** (`image.heic-encode`): Needs an HEVC (H.265) encoder: huge and patent-encumbered.
- **Decode JPEG XL** (`image.jxl-decode`): Needs a JPEG XL codec (modular + VarDCT); no small pure-JS implementation is feasible.
- **Encode JPEG XL** (`image.jxl-encode`): Needs a JPEG XL encoder; no small pure-JS implementation is feasible.
- **OCR Image to Text** (`image.ocr`): Needs an OCR model (text detection + recognition).
- **Search images by recognized text** (`search-images-by-recognized-text`): Needs OCR on every image.
- **Webcam Photo** (`webcam-photo`): A live camera capture, not a file transformation; belongs to the device camera capability.

### PDF

- **PDF to WebP** (`pdf-to-webp`): Rasterizes pages (same blocker as pdf.page-to-image) and then needs a WebP encoder.
- **OCR PDF (Searchable)** (`pdf.ocr`): Needs page rasterization and a trained text-recognition model (e.g. Tesseract data); neither can be written honestly as plain on-device TypeScript.
- **PDF Page to Image** (`pdf.page-to-image`): Needs a full page rasterizer with font outline engines (TrueType, CFF, Type1) plus bundled outlines for the 14 non-embedded standard fonts; without them text would be missing or wrong. Use pdf.page-to-svg for a faithful vector page.
- **PDF to Images** (`pdf.to-images`): Same as pdf.page-to-image: raster output needs a font rasterizer and bundled standard-font outlines, which are not available offline here. pdf.page-to-svg / pdf-viewer give vector pages instead.

### Files, audio, video

- **AirDrop / send files to another Mac** (`airdrop-send-files-to-another-mac`): AirDrop is an OS service between Apple devices; a tool can't reach it.
- **Back up exports to a cloud folder** (`back-up-exports-to-a-cloud-folder`): Writes to a cloud provider's storage: needs a server account, not on-device work.
- **Choose an action for selected files** (`choose-an-action-for-selected-files`): An OS share/action-sheet workflow, not a computation; the app's own file picker already covers choosing files.
- **Choose and open files** (`choose-and-open-files`): Opening files in other apps is an OS file-picker/launcher action, not a tool.
- **Cloud-storage / Amazon S3 access** (`cloud-storage-amazon-s3-access`): S3 is a remote network service needing credentials and requests; tools run offline.
- **Collect selected files in a staging folder** (`collect-selected-files-in-a-staging-folder`): Moving files between folders on the device's file system is an OS action; tools only receive picked copies (files.zip / rule-based-file-organization give the bundled result).
- **Convert, clean and rename selected files** (`convert-clean-and-rename-selected-files`): A desktop automation chaining arbitrary converters on the file system; the individual steps exist as tools (convert, rename).
- **File captures into chosen folders** (`file-captures-into-chosen-folders`): Saving captures into the phone's folders is a file-system/OS action outside a tool.
- **FTP file operations** (`ftp-file-operations`): FTP needs network sockets to a server.
- **Manage local files** (`manage-local-files`): General file management (move, delete, open) is the OS file manager's job, not a pure tool.
- **Name screenshot copies from the first visible text** (`name-screenshot-copies-from-the-first-visible-text`): Needs OCR of the screenshot, which is an ML model/native engine, not feasible as hand-written code here.
- **Process a selected PDF folder** (`process-a-selected-pdf-folder`): A desktop batch workflow over PDFs; PDF processing belongs to the pdf tool bucket and the folder step is an OS action.
- **Save recording locally without uploads** (`save-recording-locally-without-uploads`): Recording needs the microphone/camera (native capture APIs), not a tool on supplied input.
- **Sync journal files through iCloud** (`sync-journal-files-through-icloud`): iCloud sync is an OS/cloud service.
- **Transfer using SFTP** (`transfer-using-sftp`): SFTP needs SSH network connections to a server.
- **Encode AAC/M4A (Apple)** (`audio.to-m4a`): AAC encoding is a heavy patented psychoacoustic codec (Apple's encoder in the original); not feasible to hand-write well. Lossless FLAC/WAV/AIFF output is available.
- **Encode MP3 (LAME VBR)** (`audio.to-mp3`): MP3 encoding (LAME VBR) is a full psychoacoustic encoder; not feasible to hand-write here. Lossless FLAC/WAV/AIFF output is available.
- **Control music** (`control-music`): Controls the system music player: an OS media-session API, not a tool.
- **Best Thumbnail Frame** (`media.best-thumbnail`): Needs decoding video frames (H.264/HEVC/VP9/AV1 decoder) and image analysis; no codec on-device in tools.
- **Compress Video** (`media.compress`): Re-encoding video to H.264 needs a video encoder.
- **Video Contact Sheet** (`media.contact-sheet`): Needs decoding video frames (video decoder).
- **Convert Video** (`media.convert`): Codec/container conversion needs video and audio decoders/encoders; stream-copy jobs are covered by extract-audio, mute, trim and split.
- **Crop Video** (`media.crop`): Cropping changes pixels, so frames must be decoded and re-encoded.
- **Change Frame Rate** (`media.fps`): Changing frame rate requires re-encoding (frame drop/dup with a video encoder).
- **Video Frame to Image** (`media.frame`): Grabbing a frame needs a video decoder.
- **Extract Video Frames** (`media.frames`): Extracting frames needs a video decoder.
- **Black & White Video** (`media.grayscale`): Changes pixels: needs decode and re-encode.
- **Resize Video** (`media.resize`): Scaling needs decode and re-encode.
- **Reverse Video** (`media.reverse`): Reversing video needs decoding every frame and re-encoding.
- **Change Video Speed** (`media.speed`): Retiming video and audio needs re-encoding (frame timing plus audio time-stretch on compressed audio).
- **Video to GIF** (`media.to-gif`): Needs decoding video frames.
- **Watermark Video** (`media.watermark`): Overlaying an image changes pixels: needs decode and re-encode.
- **Open YouTube ambient streams** (`open-youtube-ambient-streams`): Opens a network stream on YouTube; needs the network and a player.
- **Play a supplied podcast episode** (`play-a-supplied-podcast-episode`): Playback is a native audio-player job, not a tool that returns a result.
- **Screen Recorder** (`screen-recorder`): Needs the OS screen-capture API.
- **Voice Recorder** (`voice-recorder`): Needs microphone capture (native API).
- **Webcam Recorder** (`webcam-recorder`): Needs camera capture (native API).

## Folded into another tool

- `text.convert-document` → `text.pandoc-convert`
- `csvto-json` → `data.csv-to-json`
- `jsonto-csv` → `data.json-to-csv`
- `standard-deviation--cyberchef` → `standard-deviation--jellykit`
- `convert-to-natoalphabet` → `text-to-nato-alphabet`
- `wifi-qr` → `wifi-qr-code-generator`
- `util.qr` → `export-qr-as-pdf-svg`
- `media.info` → `media.mediainfo`
- `design.color` → `colour`
- `meta-tag-generator` → `meta`
- `data.json-format` → `jsonbeautify`
- `text.count` → `wc`
- `jwt-parser` → `dev.jwt-decode`
- `image.watermark` → `watermark`
- `pdf.info-json` → `pdf.info`
- `files.stat-json` → `files.stat`
- `files.list-json` → `files.list`
