# ADR 0207: two texts that never met are a question

- Status: Accepted 2026-12-27
- Date: 2026-12-27
- Related: ADR 0022 (no data loss), ADR 0168 (a new sync code, what is kept aside)

## Context
Two devices that were used apart meet for the first time and hold different texts in the same field or entry. The newer stamp won and the other text was gone from the app without a word, on every way of meeting. It was only left in History on the device where it was typed. A question needs a last common state to tell an edit from an old text, and at a first meeting there is none.

## Decision
Where two texts of one cell meet, the losing one becomes a question unless one of the two devices had already met the writer of the other's text.
- A cell's stamp names its writer, also where the text was there before the first round. A device's content lists the devices it has met.
- Content that names no device is what a person chose to take ("kept aside"). There every differing text is asked about, except over the very text it was typed over.
- What a device's library holds as of its last sync, when its store starts anew from that, is stamped at time 0, one below a text from before a first sync (time 1). Such a text was both devices', so an edit of it is no question. Against a text from before a first sync it is one. Every comparison so far reads 0 like 1: as old as can be.
- Between people who share an app nothing changes: this is about one person's devices. So both texts have to be from devices of theirs: this one, or one that either list of devices names. A text of somebody else reaches a person's own sync under a device neither list knows; asking about it made people choose between their own later edit and the text it was typed over. What a share holds as of its last round keeps time 1 in the share's own store.
- Nothing is asked where the texts are the same, where only one side has the entry, or about the app's own starting data.
- Where one of the texts has no time of its own, the question's id is `first:<hash of one text>|<hash of the other>`. Both devices make the same one, so one answer closes it on both.
- What a person typed before the first round counts as theirs when it is kept aside for a new sync code, no longer as sample data.

## Why
It uses what the stamps and the list of devices already say, so nothing new is stored in the data. The id goes into the field for ids that a question has.

## Alternatives considered
1. Ask about every difference at a first meeting: sample rows of two versions of an app would raise a pile of questions.
2. "Neither side knows any device of the other": a restored backup or a device that met a third one carries names along, and the text would go unasked.
3. Keep both texts as two entries: a field such as a memo has room for one.

## Consequences
- Many differing entries make as many questions. None is dropped, however many; the entry shows one text meanwhile.
- An entry deleted without having seen the other text is not asked about. In the cases tested, that text is in place or in History or the trash of one device.
- Sample rows from a version of the app that neither device has now can raise a question.
