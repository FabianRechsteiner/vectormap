import json, pathlib, random, sys
from PIL import Image, ImageDraw, ImageFilter
root=pathlib.Path(sys.argv[1])
asset=root/'assets/prisma'
asset.mkdir(parents=True,exist_ok=True)
patterns={}
for name in ['garden','meadow','forest','vine','stone','reed','path','road']:
 rng=random.Random(name); im=Image.new('RGBA',(128,128)); d=ImageDraw.Draw(im)
 if name=='stone':
  for row in range(16):
   y=row*8
   # Irregular courses, quiet grout, and varied stone tones rather than a grid.
   for col in range(-1,8):
    x0=col*16+(row%2)*8+rng.randrange(-2,3)
    d.rectangle((x0,y+1,x0+13,y+6),fill=rng.choice([(84,70,59,11),(93,77,62,30),(250,238,215,43)]))
    d.line((x0,y+7,x0+12,y+7),fill=(74,62,53,39),width=1)
 elif name=='vine':
  for y in range(0,128,16):
   d.line((0,y,127,y),fill=(49,81,40,64),width=2)
   d.line((0,y+2,127,y+2),fill=(219,215,137,46),width=1)
 else:
  dark,light,count={
   'garden':((61,93,51,50),(239,225,144,65),200),
   'meadow':((66,101,36,62),(228,219,135,60),155),
   'forest':((20,54,46,60),(130,161,100,50),240),
   'reed':((41,90,67,62),(216,204,145,64),155),
   'path':((94,77,57,65),(253,236,199,75),480),
   'road':((67,66,63,42),(243,239,227,40),700),
  }[name]
  # Broader irregular coverage makes vegetation legible without dense repeated blades.
  if name in ('garden','forest','meadow'):
   for j in range(40):
    x,y=rng.randrange(128),rng.randrange(128)
    a,b=rng.randrange(3,10),rng.randrange(2,6)
    c=rng.choice([dark[:3]+(35,),light[:3]+(34,)])
    for sx in (-128,0,128):
     for sy in (-128,0,128):d.ellipse((sx+x-a,sy+y-b,sx+x+a,sy+y+b),fill=c)
   im=im.filter(ImageFilter.GaussianBlur(1.4));d=ImageDraw.Draw(im)
  for i in range(count):
   x,y=rng.randrange(3,125),rng.randrange(3,124)
   c=rng.choice([dark,light])
   if name in ('garden','meadow','reed') and i%3==0:d.line((x,y,x+1,y-3),fill=c,width=1)
   else:d.ellipse((x,y,x+rng.randrange(1,4),y+rng.randrange(1,3)),fill=c)
 patterns['mat_'+name]=im
for scale,suffix in [(1,''),(2,'@2x')]:
 sz=64*scale; atlas=Image.new('RGBA',(sz*4,sz*((len(patterns)+3)//4))); meta={}
 for i,(name,img) in enumerate(patterns.items()):
  x=i%4*sz;y=i//4*sz
  atlas.paste(img.resize((sz,sz),Image.Resampling.LANCZOS),(x,y))
  meta[name]={'width':sz,'height':sz,'x':x,'y':y,'pixelRatio':scale}
 atlas.save(asset/f'materials-v2{suffix}.png',optimize=True)
 (asset/f'materials-v2{suffix}.json').write_text(json.dumps(meta,separators=(',',':'))+'\n')
s=json.loads((root/'styles/ch.vectormap.lightbasemap.json').read_text())
# Keep the cadastral source for other AV layers, but omit parcel marks here.
parcel_marks={'LS_Liegenschaften','LS_Liegenschaften_projektiert','LS_Grenzpunkte'}
# Omit numerical elevation and lake-depth labels, but not their linework.
numeric_elevation_labels={'contour_line_pt','spot_elevation'}
obsolete_surface_edges={'building_casing'}
s['layers']=[layer for layer in s['layers']
             if layer['id'] not in parcel_marks | numeric_elevation_labels | obsolete_surface_edges and layer.get('source')!='relief_v1.0.0']
s['sources'].pop('relief_v1.0.0',None)
s['sources']['vm-relief']={
 'type':'raster-dem','url':'https://tiles.mapterhorn.com/tilejson.json',
 'encoding':'terrarium','tileSize':512,'maxzoom':17,
 'attribution':'<a href="https://mapterhorn.com/attribution/">© Mapterhorn</a> | <a href="https://www.swisstopo.admin.ch/de/hoehenmodell-swissbathy3d">© swisstopo</a>'
}
s['name']='Vectormap Prisma'
s['metadata']={'vectormap:style':'prisma','vectormap:revision':13}
s['sprite']=[{'id':'default','url':s['sprite']},{'id':'stadt','url':'/assets/prisma/materials-v2'}]
# Use a consistent colour family for the generalized swisstopo base and
# AV refinements. AV brings finer shapes, not a completely new palette.
water='#8ca4a9'  # Muted water matte, shared by the two geometry sources
forest='#859f89'
park='#d4dcc9'
field='#e7e8da'
road='#cbc8bf'
building='#b7a399'
ice='#d9e9ed'
colors={
 'background':'#f0eee6','av_forest':forest,'av_garden':park,'av_farmland':field,
 'av_wetland':'#a3beb4','av_quarry':'#d3c7b3','av_sand':'#d9cdb7','av_rock':'#c5c1b8',
 'av_glacier':ice,'av_water':water,'av_water_tank':water,
 'av_airport':'#d3d0c7','av_rail':'#c3bfb9','av_road':road,
 'av_sidewalk':'#e1dbce','av_traffic_island':'#d9d4c7','av_other_paved':'#ded5c6',
 'av_building':building,'av_surface_other':'#dedfd0','building':building,
 'landcover':['match',['get','class'],['forest','wood'],forest,['ice','glacier'],ice,
                'wetland','#a3beb4','sand','#d9cdb7',
                ['match',['get','subclass'],['park','allotments','recreation_ground','golf_course'],park,field]],
 'landuse':['match',['get','class'],'pitch',park,['landfill','quarry'],'#d3c7b3',field],
 'water':water,'landuse_parking':'#ded5c6',
 'aeroway_polygon_fill':['match',['get','class'],'runway_grass',field,'#d3d0c7']
}
layers={layer['id']:layer for layer in s['layers']}
surface_handoff=15
av_tile_floor=13

def ramp(*stops):
 return ['interpolate',['linear'],['zoom'],*stops]

def surface_opacity(alpha):
 return ['step',['zoom'],0,surface_handoff,alpha]

# Generalized backings stay below detailed AV, rather than fading both
# simultaneously. In places without detailed coverage, base water remains.
backings=['landcover','landuse']
for key in backings:s['layers'].remove(layers[key])
first_av=s['layers'].index(layers['av_forest'])
s['layers'][first_av:first_av]=[layers[key] for key in backings]
# One terrestrial hillshade in both projections, over vegetation and beneath
# the exclusive water mask. In 3D the control reuses the same Mapterhorn DEM.
s['layers'].remove(layers['water'])
i=s['layers'].index(layers['av_water'])
s['layers'][i:i]=[{
 'id':'vm-relief-shading','type':'hillshade','source':'vm-relief',
 'paint':{'hillshade-exaggeration':.33,'hillshade-shadow-color':'#3d5362',
          'hillshade-highlight-color':'#f7f4e9','hillshade-accent-color':'#7b847e',
          'hillshade-illumination-direction':315,'hillshade-illumination-anchor':'map'}
}, layers['water']]
for id,l in layers.items():
 p=l.get('paint',{})
 if id in colors:p['background-color' if id=='background' else 'fill-color']=colors[id]
 if l.get('source')=='vectormap_av' and l.get('source-layer')=='Bodenbedeckung' and l['type']=='fill':
  p['fill-opacity']=surface_opacity(1)
 if id in ('av_building','building') and 'fill-outline-color' in p:p['fill-outline-color']='#a28f86'
# Generalised surfaces stop exactly where the AV Bodenbedeckung begins.
# Shared colours and non-zero opacity prevent a flash through the handoff.
coarse_surfaces=(
 'water','water_line','water_line_intermittent','water_outline',
 'landcover','landcover_casing','pattern_landcover','landuse','landuse_outline',
 'landuse_parking','landuse_parking_outline','aeroway_polygon_fill','aeroway_polygon_casing',
 'building','construct','road_fill','road_casing'
)
for id in coarse_surfaces:
 layer=layers[id]
 layer['maxzoom']=min(surface_handoff,layer.get('maxzoom',surface_handoff))
for layer in layers.values():
 if layer.get('source')=='vectormap_av' and layer.get('source-layer')=='Bodenbedeckung' and layer['type']=='fill':
  # Tilted terrain can use coarser AV tiles than the camera zoom.
  layer['minzoom']=av_tile_floor
layers['water']['paint']['fill-opacity']=1
# A matched translucent forest tone allows the hillshade to stay visible.
wood=['any',['in',['get','class'],['literal',['forest','wood']]],
            ['==',['get','subclass'],'loose_forest']]
layers['landcover']['paint']['fill-opacity']=ramp(5,0,10,['case',wood,.46,.62],
  14,['case',wood,.65,1])
layers['av_forest']['paint']['fill-opacity']=surface_opacity(.65)
# Fields often have no coarse polygon; ease in only their colour, not
# another geometry layer, from a near-ground tint to the detail palette.
layers['av_farmland']['paint']['fill-color']=ramp(15,'#ecebdf',17.8,field)
layers['landuse']['paint']['fill-opacity']=ramp(9,0,12,.78)
layers['building']['paint']['fill-opacity']=ramp(13,0,13.5,1)
layers['landuse_parking']['paint']['fill-opacity']=ramp(14,0,15,.62)
layers['aeroway_polygon_fill']['paint']['fill-opacity']=1
layers['water_line']['paint'].update({'line-color':water,'line-opacity':ramp(7,.72,15,.72)})
layers['water_line_intermittent']['paint']['line-opacity']=ramp(13,.25,14.4,.27,15,0)
layers['water_line_intermittent']['paint']['line-color']='#78959e'
layers['water_outline']['paint']['line-color']='#78959e'
layers['pattern_landcover']['paint']['fill-opacity']=ramp(13,0,14,.22,15.4,.22,16.6,0)
for id in ('road_casing','l1_road_casing','l2_road_casing'):
 layers[id]['paint']['line-color']='#a8aaa4'
layers['road_casing']['paint']['line-opacity']=.71
layers['road_fill']['paint'].update({'line-color':road,'line-opacity':1})
for id in ('public_transport','tunnel_public_transport','l1_public_transport','l2_public_transport_aerialway'):
 layers[id]['paint']['line-color']='#756e83'
layers['transportation_label']['paint']['text-color']=['match',['get','class'],
 ['rail','transit','cable_car','gondola','chair_lift'],'#5e566d',['ferry','car_ferry'],'#315e70','#454951']
layers['park_label']['paint']['text-color']='#456953'
for id in ('waterway_line_label','water_name_point_label'):
 layers[id]['paint']['text-color']='#2d5566'
def insert(layer,before):
 i=next(i for i,l in enumerate(s['layers']) if l['id']==before);s['layers'].insert(i,layer)
# The regular l1/l2 bridge layers exclude covered bridges, which were
# formerly drawn in the at-grade road layers. Retain only this distinct
# structure depiction (not ordinary roads) after the surface handoff.
for id,opacity in [('road_casing',ramp(15,.71,16,.25,17,0)),('road_fill',ramp(16,1,17,0))]:
 original=layers[id]
 covered={**original,'id':'prisma-covered-bridge-'+id,'minzoom':15,'maxzoom':17,
          'filter':['all',original['filter'],['==',['get','subclass'],'covered_bridge']],
          'paint':{**original['paint'],'line-opacity':opacity}}
 s['layers'].insert(s['layers'].index(original)+1,covered)
def tex(name,classes,alpha):
 insert({'id':'stadt-material-'+name,'type':'fill','source':'vectormap_av','source-layer':'Bodenbedeckung',
  'minzoom':av_tile_floor,'filter':['in','Art',*classes],
  'paint':{'fill-antialias':False,'fill-pattern':'stadt:mat_'+name,
  'fill-opacity':ramp(15,0,16.15,0,17.3,alpha*.18,19,alpha*.50) if name in ('garden','meadow')
    else ramp(15,0,16,alpha*.30,18.1,alpha*.66)}},'tunnel_public_transport')
for args in [
 ('garden',['Gartenanlage'],.80),('meadow',['Acker_Wiese_Weide','Wytweide_offen'],.71),
 ('forest',['geschlossener_Wald','uebrige_bestockte','Wytweide_dicht'],.58),
 ('vine',['Reben'],.9),('stone',['uebrige_befestigte','Trottoir'],.57),
 ('road',['Strasse_Weg'],.34),('reed',['Hoch_Flachmoor','Schilfguertel'],.75),('path',['Geroell_Sand'],.57)
]:tex(*args)
# Keep the measured depth tint, with no additional lakebed hillshade.
filename='romanshorn-water-depth-av.webp'
if not (asset/filename).is_file(): raise FileNotFoundError(asset/filename)
depth_source='stadt-romanshorn-depth'
s['sources'][depth_source]={'type':'image','url':f'/assets/prisma/{filename}','coordinates':[[9.365,47.589],[9.417,47.589],[9.417,47.551],[9.365,47.551]]}
insert({'id':'stadt-lake-depth','type':'raster','source':depth_source,'minzoom':11,
        'paint':{'raster-fade-duration':0,'raster-resampling':'linear','raster-opacity':ramp(11,0,14,1)}},'water_outline')
(root/'styles/ch.vectormap.prisma.json').write_text(json.dumps(s,ensure_ascii=False,separators=(',',':'))+'\n')
