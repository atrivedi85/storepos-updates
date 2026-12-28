#!/usr/bin/env python3
"""Fetches the people (Microsoft Rocketbox, MIT licence) and puts them where the game expects them. They are not kept in this repo."""
import os, subprocess, glob, shutil
from PIL import Image
D=os.path.dirname(os.path.abspath(__file__)); G=D+'/game'; T=os.environ.get('RB','/tmp/rb')
C=['Business_Male_02','Business_Male_03','Business_Male_04','Business_Male_06','Business_Female_03','Male_Adult_07','Male_Adult_14','Female_Adult_01','Female_Adult_05','Female_Adult_09','Police_Male_02','Male_Adult_03','Male_Adult_12','Female_Adult_03','Female_Adult_08','Male_Adult_20','Construction_Male_03']
A=['m_idle_nervous_01','m_idle_neutral_01','m_crouch_idle','m_walk_neutral_01','m_run_neutral_01','f_idle_nervous_01','f_crouch_idle','f_run_neutral_01','m_idle_look_around_01','m_walk_drunk','f_walk_drunk','m_walk_bruised','f_walk_bruised','m_run_injured','f_run_injured','m_sit_chair_idle_nervous_01','m_sit_chair_idle_neutral_01','f_sit_chair_idle_neutral_01','f_sit_chair_idle_look_around']
if not os.path.isdir(T): subprocess.check_call(['git','clone','-q','--depth','1','--filter=blob:none','--no-checkout','https://github.com/microsoft/Microsoft-Rocketbox',T])
names=subprocess.check_output(['git','-C',T,'ls-tree','-r','--name-only','HEAD'],text=True).split('\n')
get=[p for p in names if p.startswith('Assets/Avatars/') and any('/'+c+'/' in p for c in C) and 'facial' not in p]+[p for p in names if p.startswith('Assets/Animations') and p.endswith('.max.fbx') and p.split('/')[-1][:-8] in A]+['LICENSE.md']
open('/tmp/get.txt','w').write('\n'.join(get)+'\n'); subprocess.check_call(['git','-C',T,'checkout','-q','HEAD','--pathspec-from-file=/tmp/get.txt'])
for c in C:
    d=glob.glob(f'{T}/Assets/Avatars/*/{c}')[0]; o=f'{G}/people/{c}'; os.makedirs(o,exist_ok=True); shutil.copy(f'{d}/Export/{c}.fbx',o+'/m.fbx')
    for t in glob.glob(d+'/Textures/*.tga'):
        k='_'.join(os.path.basename(t)[:-4].split('_')[1:])
        if 'specular' in k: continue
        im=Image.open(t); im.thumbnail((1024,1024)); im.save(f'{o}/{k}.png')
os.makedirs(G+'/anim',exist_ok=True)
for a in A: shutil.copy(glob.glob(f'{T}/Assets/Animations/*/{a}.max.fbx')[0],f'{G}/anim/{a}.fbx')
shutil.copy(T+'/LICENSE.md',G+'/people/LICENSE-Rocketbox.txt'); print('people ready:',len(C),'models,',len(A),'movements')

# zombie skins are painted over the people's own pictures (last part of level/tex2.py)
os.chdir(D+'/level'); exec(open('tex.py').read().split('f=marble(1024')[0]+'\n# zombie skins'+open('tex2.py').read().split('# zombie skins',1)[1]); print('zombie skins:',len(glob.glob(G+'/people/*/zhead_color.png')))
