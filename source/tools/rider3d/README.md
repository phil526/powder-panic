# Pema as a rigged 3D model (0.5.0)

Made 7 Dec 2026 the same way as RUSH HOUR's rider, passenger and drivers (Philip: "Follow the same process that we
did with rush hour"; he approved up to 40 Higgsfield credits on a card). **37 credits were spent**: 2 for the
turnaround picture and 35 for the model.

1. Turnaround: Higgsfield `gpt_image_2_6`, 16:9, 2k, high quality (2 credits), with two crops of the ChatGPT sheet
   `art/sheets/pp_sheet_01_pema_turnaround.jpg` (the four small standing views and the action pose) as references.
   Four views in one row (front, three-quarter, side, back), standing, arms a little out, no board, plain grey
   background, no logos. Result: `art/sheets/pema_turnaround_hf.png` (2688x1520).
2. `python3 cut_turnaround.py ../../art/sheets/pema_turnaround_hf.png input/pema` -> four 1024 squares.
3. Higgsfield "Multi-Image to 3D" (Meshy): textured, rigged, 16,000 triangle target, triangles, height 1.5 m,
   35 credits, about four minutes. No `pose_mode` (see RUSH HOUR's notes: "a-pose" re-poses the hands).
   Result: `generated/pema_meshy_raw.glb` (4.9 MB, 16,000 triangles, 24 bones, one 2048 texture).
4. `python3 prep_glb.py generated/pema_meshy_raw.glb ../../assets/models/pp_character_pema 2048 82`
5. `python3 pack_glb.py ../../assets/models/pp_character_pema.glb` (last: 752 KB -> 407 KB). Texture JPEG 874 KB.

In the game: `src/render/PemaModel.ts` poses the skeleton every frame. BoarderView still works out the whole pose
on the old eleven-part Blender stand-in (now hidden) and the model copies it: pelvis to the stand-in's hips, torso
and head turns, boots on the board by two-bone IK, arms pointing where the stand-in's arms point. So every 0.4.0
reaction, trick and pose carries over, and new poses are still written in BoarderView. If the model files are
missing or fail to load, the stand-in shows as before.
