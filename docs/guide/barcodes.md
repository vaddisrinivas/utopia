---
title: Barcodes and QR Codes
summary: Scan QR codes and barcodes, and turn any app or its data into a QR code to open on another device.
---

# Barcodes and QR Codes

Utopia scans QR codes and common barcodes with your camera, offline. It also makes QR codes: for an app, for an app with its data, or to pair devices. Use them to move an app from one device to another without a server.

## Show an app as a QR code

1. Open the app, then open its menu.
2. Choose **QR code** to share the app, or **QR code with my data** to include what you've added.
3. Hold the code up to the other device.

A small app is in the code itself. A larger one from the catalog that you haven't changed shows its address, `https://<your domain>/app/<id>`: the other device gets the app from the catalog, without your data. Where Utopia is installed, the link opens there, and an app you don't have shows in **Discover** first. One you made or changed says "Too large for a QR: share it as a link or a file".

**QR code with my data** never sends anything by itself. When the app with your data is too large for a code, Utopia says so and offers a **live share**: only when you tap **Start live share** is your data in that app sent, sealed, through relay servers. Whoever scans the code gets it and your later changes, until you stop sharing in the app's settings, under **People**.

The same sheet appears for pairing sync (**Settings → Storage → Pair**) and for a live share link (the app menu → **Share data live** → **QR**).

## Scan a code

Open the scanner from **Discover → Scan**, or the **Scan** button on the **Command** home layout. Allow the camera when asked. Nothing leaves your device.

Point it at a Utopia code. It handles:

- **An app, or an app with data:** opens the install screen, which shows what the app asks for before it's added. See [Getting started](getting-started.md).
- **A sync pairing:** adds this device to your sync (the same code goes to **Settings → Storage**). Start it with **Scan to pair**.
- **A shared app to join:** joins a live shared space. See [Sharing](sharing.md).
- **A web link:** opens it in your browser.
- **Anything else:** shows the text on screen, up to 400 characters.

The in-app scanner reads QR codes only. For other barcodes, use an app that asks for a scan (below).

## Draw a barcode in an app

The `barcode` function draws a code as SVG, offline, for the Svg component: `{"component": "Svg", "svg": {"@call": "barcode", "args": {"kind": "code128", "value": {"@path": "/item/sku"}}}, "width": 240, "height": 100}`. Kinds are `qr`, `code128`, `ean13`, `ean8`, `upca`, `upce`, `code39`, `itf`, `datamatrix`, `pdf417` and `aztec`. Add `"text": true` to print the value under a 1D code. A value the kind cannot hold (an EAN-13 with a wrong check digit, letters in a UPC) gives an empty picture, so check it with a field first.

## Scan inside an app

An app can ask Utopia to scan. It needs the **camera** permission, which you grant when you open the app. The scanner reads:

- QR code
- EAN-13, EAN-8, UPC-A, UPC-E (product barcodes)
- Code 128, Code 39
- PDF417
- Data Matrix

The app gets the code's text. Apps use it for things like adding a product by barcode.

Closing the scanner without a code gives the app nothing, and the app can say so.

## Add an app from a link

Anyone can share an app as a link instead of a code: the app menu → **Share link**. The link carries the whole app, so nothing is downloaded from anywhere. Opening it shows the same install screen.

## Where it works

| Web | Mac app | iPhone / iPad | Android |
| --- | --- | --- | --- |
| Yes, in-page camera sheet, works offline | Expected to work with the Mac camera; not checked on a Mac yet | Yes, built in | Yes, built in |

On the web, browsers without a built-in barcode reader (Safari, Firefox, Windows) use a bundled one, so scanning still works offline.

## Limits

- The in-app Scan screen reads QR codes only.
- Very large apps with data may need many codes. Share a link or file for those.
- A `utopia://run/…` [action link](action-links.md) in a QR code isn't run by the Scan screen. Use your phone's camera app for those.
