import argparse, math, pathlib, tempfile, urllib.request, zipfile
import numpy as np
from PIL import Image
from osgeo import gdal, ogr, osr
from scipy.interpolate import PchipInterpolator
from scipy.ndimage import distance_transform_edt, gaussian_filter
gdal.UseExceptions()
parser = argparse.ArgumentParser(description='Build the measured Romanshorn bathymetry overlay')
parser.add_argument('zip', type=pathlib.Path, help='Official Lake Constance ESRI ASCII grid ZIP')
parser.add_argument('output', type=pathlib.Path, help='Asset output directory')
parser.add_argument('--water-tiles', type=pathlib.Path, help='Optional directory with cached z14 x-y.pbf tiles')
args = parser.parse_args()
scratch = tempfile.TemporaryDirectory(prefix='vectormap-bathy-')
work = pathlib.Path(scratch.name)
target = args.output
target.mkdir(parents=True, exist_ok=True)
west,south,east,north=9.365,47.551,9.417,47.589
R=6378137
X=lambda lon:R*math.radians(lon)
Y=lambda lat:R*math.asinh(math.tan(math.radians(lat)))
bounds=(X(west),Y(south),X(east),Y(north))
w,h=1536,1600
with zipfile.ZipFile(args.zip) as z:
 names=[f'swissBATHY3D_CHLV95_LN02_{x}_{y}.asc' for x in range(2744,2751) for y in range(1267,1274)]
 files=[str(z.extract(n,work)) for n in names if n in z.namelist()]
vrt=gdal.BuildVRT('',files,options=gdal.BuildVRTOptions(outputSRS='EPSG:2056'))
ds=gdal.Warp('',vrt,format='MEM',dstSRS='EPSG:3857',outputBounds=bounds,width=w,height=h,resampleAlg='bilinear',dstNodata=-9999)
a=ds.ReadAsArray()
srs=osr.SpatialReference();srs.ImportFromEPSG(3857)
mask_ds=gdal.GetDriverByName('MEM').Create('',w,h,1,gdal.GDT_Byte)
mask_ds.SetGeoTransform(ds.GetGeoTransform());mask_ds.SetProjection(ds.GetProjection())
mm=ogr.GetDriverByName('Memory').CreateDataSource('')
layer=mm.CreateLayer('water',srs,ogr.wkbUnknown)
N=2**14
xy=lambda lon,lat:(int((lon+180)/360*N),int((1-math.asinh(math.tan(math.radians(lat)))/math.pi)*.5*N))
x0,y0=xy(west,north);x1,y1=xy(east,south)
classes=set()
for x in range(x0,x1+1):
 for y in range(y0,y1+1):
  tile=f'{x}-{y}.pbf'
  cached=args.water_tiles / tile if args.water_tiles else None
  p=cached if cached and cached.is_file() else work / tile
  if not p.exists():
   url=f'https://vectortiles0.geo.admin.ch/tiles/ch.swisstopo.base.vt/v1.0.0/14/{x}/{y}.pbf'
   with urllib.request.urlopen(url,timeout=15) as r:p.write_bytes(r.read())
  mvt=gdal.OpenEx(str(p),gdal.OF_VECTOR,allowed_drivers=['MVT'],open_options=[f'X={x}',f'Y={y}','Z=14'])
  if not mvt: continue
  wl=mvt.GetLayerByName('water')
  if not wl: continue
  for f in wl:
   v=f.GetField('class');classes.add(v)
   if v!='lake': continue
   dest=ogr.Feature(layer.GetLayerDefn());dest.SetGeometry(f.GetGeometryRef());layer.CreateFeature(dest)
assert layer.GetFeatureCount()>0,classes
gdal.RasterizeLayer(mask_ds,[1],layer,burn_values=[1])
water=mask_ds.ReadAsArray().astype(bool)
# Smooth only measured water cells: land/NoData must never turn into a
# synthetic depth cliff. Render at higher resolution, not with invented detail.
support=(a!=-9999)&water&(a<=395.59+.40)
measured=np.maximum(0,395.59-a)
assert support.sum()>w*h*.15 and measured[support].min()<1 and measured[support].max()>25
weights=gaussian_filter(support.astype('float32'),sigma=2.4)
depth=gaussian_filter(np.where(support,measured,0),sigma=2.4)/np.maximum(weights,1e-6)

# Use GTA's #47B0D0 lake fill as the open-water anchor, with lighter,
# turquoise shallows and restrained colour changes in water of greater depth.
stops=[0,2.5,6,12,24,45,85]
colors=np.array([[168,227,214],[151,219,213],[122,206,212],[100,192,209],
                 [82,181,208],[71,176,208],[71,176,208]])
base=np.array([96,169,191])
rgb=PchipInterpolator(stops,colors,axis=0)(np.clip(depth,stops[0],stops[-1]))

def smoothstep(t):
 t=np.clip(t,0,1)
 return t*t*t*(t*(6*t-15)+10)

# Smooth support edge including NoData, and smoothly extinguish colour
# differences well before the rectangular data extent. The final water
# polygon mask is applied after smoothing so the image cannot tint land.
valid=smoothstep(distance_transform_edt(support)/11)
shore_distance=distance_transform_edt(water)
shore=smoothstep(shore_distance/2)

ys=np.minimum(np.arange(h),np.arange(h)[::-1])
xs=np.minimum(np.arange(w),np.arange(w)[::-1])
extent=smoothstep(ys/172)[:,None]*smoothstep(xs/160)[None,:]
# Avoid any depth colour outside measured support or at the overlay edge.
coverage=shore*extent*valid
alpha=np.round(coverage*255).astype('uint8')
assert not alpha[~support].any()
assert not (alpha[0].any() or alpha[-1].any() or alpha[:,0].any() or alpha[:,-1].any())
assert np.count_nonzero(alpha)>12000
pixels=np.dstack((np.round(rgb).astype('uint8'),alpha))
pixels[alpha==0,:3]=base
name='romanshorn-water-depth.webp'
Image.fromarray(pixels,'RGBA').save(target/name,lossless=True,method=6,exact=True)
print(name, 'visible measured cells:', np.count_nonzero(alpha), 'peak opacity:', alpha.max())
