# Ayame privacy policy

Ayame is a tracker for anime, manga, films and books. It has no account, no
server of its own and no analytics. This page explains what leaves your
device and why.

## What stays on your devices

Everything you enter (titles, progress, ratings, notes, tags, covers and
history) is stored only on your own devices: in the app's local storage on
Android, and in `%APPDATA%\Ayame` on Windows.

## Wi-Fi sync

When you pair a phone with your computer, the two exchange your library
directly over your local network. Every message is encrypted with the key in
the pairing code. Nothing passes through the internet.

## AniList

When you search for a title, or when Ayame checks whether new episodes of a
show you follow have aired, it asks [AniList](https://anilist.co) for that
title's public information. When you import your list by AniList username, it
asks AniList for that user's public list. These requests contain the title or
username, never your library.

## Open Library

When you search for a book, Ayame asks [Open Library](https://openlibrary.org),
run by the Internet Archive, for that title. The covers of books added this way
are loaded from there too. These requests contain the title or the cover's
number, never your library.

## Update check

Once a day the Windows and Android apps ask github.com which Ayame release
is the newest, to tell you when there's a newer version. The request
carries nothing about you or your library; GitHub sees it like any visit to
a public page. When you choose to update, the app downloads the new version
and its checksum from the same release, which is all it sends.

## Google Drive (optional)

If you connect Google Drive, Ayame asks Google for one permission:
`drive.appdata`, a hidden folder in your Drive that only Ayame can see. Ayame
cannot see, open or change any other file in your Drive.

In that folder Ayame keeps:

- an encrypted copy of your custom covers, and
- an encrypted backup of your library, if you turn that on.

Both are encrypted on your device before upload, with a key that is kept on
your devices and never sent to Google. Google stores the encrypted files as
part of your Drive and cannot read them.

Ayame's use of information received from Google APIs adheres to the
[Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy),
including the Limited Use requirements. The data is used only to store and
restore your own backups, is never shared with anyone, and is never used for
advertising.

You can disconnect Drive at any time in Settings → Google Drive, and remove
Ayame's access at <https://myaccount.google.com/permissions>. Removing the app
there also deletes its hidden folder.

## Notifications

On Android, Ayame can remind you when a new episode of a show you are watching
airs. The reminders are scheduled on the phone itself.

## Contact

Questions about this policy: open an issue at
<https://github.com/Misaka545/ayame/issues>.
