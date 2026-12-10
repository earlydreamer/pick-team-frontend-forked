from pathlib import Path
from bs4 import BeautifulSoup
from PIL import Image,ImageDraw,ImageFont
import subprocess,tempfile
root=Path(__file__).resolve().parents[1]
soup=BeautifulSoup((root/'source/board.html').read_text(),'html.parser')
base_css=soup.style.text
supp=(root/'source/print.css').read_text()
# preserve board coordinates at css reference size 1536x1024; render vectorized snippets as independent pages
areas=[
 ('landing',535,639,8,9),('workspace',792,639,553,9),('mobile',174,639,1355,9),
 ('auth',362,340,8,675),('discovery',445,340,380,675),('kanban',452,340,835,675),('approval',233,340,1295,675),
]
board=Image.new('RGB',(3840,2560),'#0d1123')
fontpath='/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc'
font=ImageFont.truetype(fontpath,23)
draw=ImageDraw.Draw(board)
labels=['01. 랜딩 페이지 (Desktop)','02. 워크스페이스 (Desktop)','03. 워크스페이스 (Mobile)','04. 로그인 / 회원가입','05. 팀원 찾기 / PR 카드','06. 칸반 보드','07. 작업 승인']
for index,(name,w,h,x,y) in enumerate(areas):
 section=soup.select_one('section.frame.'+name)
 assert section, name
 css=f'''{base_css}\n{supp}\n@page {{size:{w}px {h}px;margin:0}}\nhtml,body {{width:{w}px;height:{h}px;margin:0;overflow:hidden;background:white}}\n.frame {{position:absolute!important;left:0!important;top:0!important;width:{w}px!important;height:{h}px!important;}}\n'''
 html=f'<!doctype html><html lang="ko"><head><meta charset="utf-8"><base href="{(root / "source/").as_uri()}/"><style>{css}</style></head><body>{str(section)}</body></html>'
 with tempfile.TemporaryDirectory() as td:
  td=Path(td)
  file=td/'section.html';file.write_text(html)
  pdf=td/'section.pdf';out=td/'image'
  subprocess.run(['weasyprint','-q',str(file),str(pdf)],check=True)
  subprocess.run(['pdftoppm','-f','1','-l','1','-scale-to-x',str(round(w*2.5)),'-scale-to-y',str(round(h*2.5)),'-png','-singlefile',str(pdf),str(out)],check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
  im=Image.open(str(out)+'.png').convert('RGB').resize((round(w*2.5),round(h*2.5)))
  board.paste(im,(round(x*2.5),round(y*2.5)))
  im.save(root/'screen-references'/f'{index+1:02d}-{name}-vector-reference-4k.png')
 draw.text((round(x*2.5),round((y-9)*2.5)),labels[index],font=font,fill='#F5F5FF')
board.save(root/'board/pickteam-reference-board-4k.png',optimize=True)
board.resize((1536,1024),Image.Resampling.LANCZOS).save(root/'board/pickteam-reference-board-preview.png')
print('4k board:',board.size)
