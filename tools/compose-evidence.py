# Realism-pass evidence composer.   python3 tools/compose-evidence.py <rpf_dir> <rpb_dir> <out_dir>
#   <rpf_dir>  fresh stills of the final build: m/ (shots-master), c/ (shots-chars), k/ (shots-cars), w/ (shots-world), b/ (shots-beach)
#   <rpb_dir>  the v4 "before" beach still (b/beach_day.png); the other "before" images come from screenshots/blender-pass/
#   <out_dir>  screenshots/realism-pass  (JPEG, longest side <= 1280 px)
import os, sys
from PIL import Image, ImageDraw, ImageFont

F, B, OUT = sys.argv[1], sys.argv[2], sys.argv[3]
os.makedirs(OUT, exist_ok=True)
BP = 'screenshots/blender-pass'

def save(im, name, q=82):
    im = im.convert('RGB'); m = max(im.size)
    if m > 1280: s = 1280 / m; im = im.resize((round(im.width * s), round(im.height * s)), Image.LANCZOS)
    im.save(os.path.join(OUT, name), 'JPEG', quality=q, optimize=True)

def src(rel): return Image.open(os.path.join(F, rel))

hero = [
    ('01_menu', 'm/00_menu'), ('02_day_street', 'm/01_day'), ('03_sunset_street', 'm/02_sunset'), ('03b_sunset_coast_beach', 'b/beach_day'),
    ('04_night_neon', 'm/03_night'), ('05_rain_wet_road', 'm/04_rain'),
    ('06_player_face_34', 'c/c_face34'), ('06b_player_face_front', 'c/c_face'), ('06c_player_blink', 'c/c_blink'), ('06d_player_talk', 'c/c_talk'),
    ('07_player_hands_gun', 'c/c_aim_hands'), ('07b_player_aim_pistol', 'c/c_aim_pistol'), ('07c_player_hands_shoes', 'c/c_hands_shoes'), ('07d_player_body', 'c/c_body'), ('07e_player_back', 'c/c_back'),
    ('08_enter_car', 'm/09_enter_car'), ('09_hero_car_closeup', 'k/car_hero_sports_front34'), ('09b_hero_car_rear34', 'k/car_hero_sports_rear34'), ('09c_hero_car_side', 'k/car_hero_sports_side'),
    ('10_driving', 'm/10_drive'), ('11_npc_crossing', 'm/12_npc_crossing'), ('12_police_chase', 'm/13_police_chase'), ('12b_police_chase_wide', 'm/13b_police_chase_wide'),
    ('13_cutscene_closeup', 'm/14_cutscene'), ('14_hud_minimap', 'm/15_hud_minimap'), ('15_chapter1_mission', 'm/16_ch1_mission'), ('16_late_mission', 'm/17_late_mission'),
    ('17_walk', 'm/05_walk'), ('17b_run', 'm/06_run'), ('17c_aim', 'm/07_aim'), ('17d_shoot', 'm/08_shoot'), ('17e_exit_car', 'm/11_exit_car'),
    ('18_outfit_lineup', 'b/outfit_lineup'), ('18b_pier_nine_peds', 'b/beach_peds'),
    ('20_car_sedan', 'k/car_sedan_front34'), ('20b_car_police', 'k/car_police_front34'), ('20c_car_coupe', 'k/car_coupe_front34'), ('20d_car_van', 'k/car_van_front34'),
    ('20e_car_truck', 'k/car_truck_front34'), ('20f_car_armored', 'k/car_armored_front34'), ('20g_car_door_open', 'k/car_sports_door_open'),
    ('20h_car_night_front', 'k/car_night_front'), ('20i_car_night_rear', 'k/car_night_rear'),
    ('21_shopfront_day', 'w/w_shopfront_day'), ('21b_shopfront_night', 'w/w_shopfront_night'), ('21c_street_lamp', 'w/w_lamp_day'), ('21d_traffic_signal', 'w/w_signal_day'),
]
for out, rel in hero:
    p = os.path.join(F, rel + '.png')
    if not os.path.exists(p): print('MISSING', rel); continue
    save(Image.open(p), out + '.jpg')

def sheet(name, files, cols, tw=640):
    ims = [Image.open(os.path.join(F, f + '.png')).convert('RGB') for f in files]
    th = round(ims[0].height * tw / ims[0].width); rows = (len(ims) + cols - 1) // cols
    sh = Image.new('RGB', (cols * tw, rows * th), (8, 8, 12))
    for i, im in enumerate(ims): sh.paste(im.resize((tw, th), Image.LANCZOS), ((i % cols) * tw, (i // cols) * th))
    save(sh, name, 80)

sheet('sheet_gameplay.jpg', ['m/00_menu', 'm/01_day', 'b/beach_day', 'm/03_night', 'm/04_rain', 'm/09_enter_car', 'm/10_drive', 'm/12_npc_crossing', 'm/13_police_chase',
                              'm/14_cutscene', 'm/15_hud_minimap', 'm/16_ch1_mission', 'm/17_late_mission', 'm/07_aim', 'm/06_run', 'm/11_exit_car'], 4, 320)
sheet('sheet_characters.jpg', ['c/c_face34', 'c/c_face', 'c/c_blink', 'c/c_talk', 'c/c_aim_hands', 'c/c_aim_pistol', 'c/c_hands_shoes', 'c/c_body', 'b/outfit_lineup'], 3, 420)
sheet('sheet_cars.jpg', ['k/car_hero_sports_front34', 'k/car_sedan_front34', 'k/car_police_front34', 'k/car_coupe_front34', 'k/car_van_front34', 'k/car_truck_front34', 'k/car_armored_front34', 'k/car_sports_door_open'], 4, 420)

def pair(name, before, after, lb='BEFORE: v4 Blender pass', la='AFTER: v5 realism pass'):
    a, b = Image.open(before).convert('RGB'), Image.open(after).convert('RGB')
    w = 1280; a = a.resize((w, round(a.height * w / a.width)), Image.LANCZOS); b = b.resize((w, round(b.height * w / b.width)), Image.LANCZOS)
    bar = 34; im = Image.new('RGB', (w, a.height + b.height + 2 * bar), (10, 10, 14)); d = ImageDraw.Draw(im)
    try: fnt = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 22)
    except Exception: fnt = None
    d.text((12, 5), lb, fill=(255, 205, 120), font=fnt); im.paste(a, (0, bar))
    d.text((12, bar + a.height + 5), la, fill=(130, 235, 255), font=fnt); im.paste(b, (0, 2 * bar + a.height))
    save(im, name, 84)

pair('before_after_character.jpg', f'{BP}/21_char_face_34.jpg', os.path.join(F, 'c/c_face34.png'))
pair('before_after_car.jpg', f'{BP}/30_car_hero_sports_front34.jpg', os.path.join(F, 'k/car_hero_sports_front34.png'))
pair('before_after_street.jpg', f'{BP}/02_day_golden.jpg', os.path.join(F, 'm/01_day.png'))
pair('before_after_night.jpg', f'{BP}/04_night_neon.jpg', os.path.join(F, 'm/03_night.png'))
pair('before_after_beach.jpg', os.path.join(B, 'b/beach_day.png'), os.path.join(F, 'b/beach_day.png'))
print('done', len(os.listdir(OUT)), 'files')
