/** Fetches every row in a year, across Supabase's default per-request row cap. */
export type AlbumPageResponse<T>={ data:T[]|null; error:{message:string}|null };
export async function collectAlbumPages<T>(
  fetchPage:(from:number,to:number)=>PromiseLike<AlbumPageResponse<T>>,
  pageSize=200,
  maxPages=250,
):Promise<T[]> {
  if(!Number.isInteger(pageSize)||pageSize<1||pageSize>1000)throw new Error("Tamaño de página inválido");
  const all:T[]=[];
  for(let page=0;page<maxPages;page++){
    const {data,error}=await fetchPage(page*pageSize,(page+1)*pageSize-1);
    if(error)throw new Error(error.message);
    const batch=data??[];
    all.push(...batch);
    if(batch.length<pageSize)return all;
  }
  throw new Error("El álbum contiene demasiados elementos. Selecciona otro año o divide el archivo.");
}

/** Exact-count pages, rejecting a shorter-than-advertised server cap and
 * inconsistent/moving result sets. The complete annual view stays bounded. */
export async function collectVerifiedAlbumPages<T extends {id:string}>(
 fetchPage:(from:number,to:number)=>PromiseLike<AlbumPageResponse<T>&{count:number|null}>,
 pageSize=200,maxRows=5000,
):Promise<T[]>{
 if(!Number.isSafeInteger(pageSize)||pageSize<1||pageSize>1000||!Number.isSafeInteger(maxRows)||maxRows<1)throw Error("Límite de álbum inválido.");
 const rows:T[]=[];const ids=new Set<string>();let total:number|null=null;
 for(let offset=0;offset<maxRows;offset+=pageSize){
   const result=await fetchPage(offset,Math.min(maxRows-1,offset+pageSize-1));
   if(result.error)throw Error("No se pudo verificar el álbum.");
   if(result.count===null||!Number.isSafeInteger(result.count)||result.count<0||result.count>maxRows)throw Error("El álbum es demasiado grande o incompleto. Consulta el resumen mensual.");
   if(total===null)total=result.count;
   if(total!==result.count||!Array.isArray(result.data)||result.data.length!==Math.min(total-offset,pageSize))throw Error("Los recuerdos cambiaron. Reintenta.");
   for(const row of result.data){if(ids.has(row.id))throw Error("Los recuerdos cambiaron. Reintenta.");ids.add(row.id);rows.push(row);}
   if(rows.length===total)return rows;
 }
 throw Error("El álbum es demasiado grande o incompleto. Consulta el resumen mensual.");
}
