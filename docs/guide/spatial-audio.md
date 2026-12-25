---
title: Spatial audio
summary: Audio entities in a scene are heard in the AR view on iPhone and Android, not elsewhere.
---

# Spatial audio

A scene can carry sounds: entities of `kind: "audio"` with `components.audio` (`volume`, `loop`, `spatial`, `refDistance`, `maxDistance`, `rolloff`). They are heard only in the AR view on iPhone and Android, from their place in the room: level falls with distance (0 past `maxDistance`) and pans left and right. `spatial: false` plays flat at `volume`.

On the web and in the 3D view the scene opens and no sound plays.
