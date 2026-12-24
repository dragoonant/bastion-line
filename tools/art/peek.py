import sys,os
from PIL import Image
fs=sys.argv[2:];n=len(fs);S=600
sheet=Image.new('RGB',(S*min(n,3),S*((n+2)//3)))
for i,f in enumerate(fs):
    im=Image.open(f).convert('RGB').resize((S,S));sheet.paste(im,((i%3)*S,(i//3)*S))
sheet.save(sys.argv[1])
