// The cinemas for demo mode, standing in for V18. Real buildings at real coordinates from the
// same OpenStreetMap rows, since made-up coordinates would not demonstrate the nearest list. Six
// in England and four in India, so GBP and INR and two clocks are all exercised.

   import type { Cinema, CinemaDetail, NearestCinema, CinemaCity } from "@/types/api";

   export interface MockCinema {
     id: number;
     name: string;
     city: string;
     state: string;
     address: string;
     latitude: number;
     longitude: number;
     currency: string;
     timezone: string;
     // How many of the four slot screens this cinema has. Every house has one room shape (10 rows
     // of 12); what varies is the screen count, so cinemas list different numbers of showtimes.
     screens: number;
   }
   
   export const CINEMAS: MockCinema[] = [
     {
       id: 1,
       name: "Everyman",
       city: "Liverpool",
       state: "England",
       address: "Whitechapel, Cavern Quarter, L1 6DA",
       latitude: 53.407184,
       longitude: -2.98644,
       currency: "GBP",
       timezone: "Europe/London",
       screens: 3,
     },
     {
       id: 2,
       name: "Odeon",
       city: "Liverpool",
       state: "England",
       address: "Paradise Street, Vauxhall, L1 8JF",
       latitude: 53.404529,
       longitude: -2.986714,
       currency: "GBP",
       timezone: "Europe/London",
       screens: 4,
     },
     {
       id: 3,
       name: "Picturehouse At FACT",
       city: "Liverpool",
       state: "England",
       address: "Wood Street, Vauxhall, L1 4DQ",
       latitude: 53.402236,
       longitude: -2.977651,
       currency: "GBP",
       timezone: "Europe/London",
       screens: 3,
     },
     {
       id: 4,
       name: "Cineworld",
       city: "Liverpool",
       state: "England",
       address: "Speke Road, Garston, L24 8QB",
       latitude: 53.349303,
       longitude: -2.880538,
       currency: "GBP",
       timezone: "Europe/London",
       screens: 4,
     },
     {
       id: 5,
       name: "Woolton Cinema",
       city: "Liverpool",
       state: "England",
       address: "Mason Street, Woolton, L25 5JH",
       latitude: 53.375578,
       longitude: -2.867719,
       currency: "GBP",
       timezone: "Europe/London",
       // A genuine single screen, so the nearby list shows one cinema with three showtimes next
       // to another with ten.
       screens: 1,
     },
     {
       id: 6,
       name: "Everyman",
       city: "Birmingham",
       state: "England",
       address: "Commercial Street, Chinese Quarter, B1 1RF",
       latitude: 52.475549,
       longitude: -1.905646,
       currency: "GBP",
       timezone: "Europe/London",
       screens: 3,
     },
     {
       id: 7,
       name: "Cinepolis",
       city: "Jaipur",
       state: "Rajasthan",
       address: "Jhotwara Road, Amba Bari, 302001",
       latitude: 26.941102,
       longitude: 75.771365,
       currency: "INR",
       timezone: "Asia/Kolkata",
       // Four screens, matching the server: V18 gives V3's original four to this cinema, which is
       // why it has the luxury hall.
       screens: 4,
     },
     {
       id: 8,
       name: "Raj Mandir Cinemas",
       city: "Jaipur",
       state: "Rajasthan",
       address: "Bhagwandas Road, Adarsh Nagar, 302004",
       latitude: 26.915425,
       longitude: 75.810083,
       currency: "INR",
       timezone: "Asia/Kolkata",
       screens: 1,
     },
     {
       id: 9,
       name: "Galaxy Cinema",
       city: "Jaipur",
       state: "Rajasthan",
       address: "Shipra Path, 302029",
       latitude: 26.836132,
       longitude: 75.778243,
       currency: "INR",
       timezone: "Asia/Kolkata",
       screens: 2,
     },
     {
       id: 10,
       name: "DT Cinema",
       city: "Delhi",
       state: "Delhi",
       address: "Alaknanda, 110048",
       latitude: 28.541408,
       longitude: 77.240061,
       currency: "INR",
       timezone: "Asia/Kolkata",
       screens: 3,
     },
   ];
   
   export const cinemaById = (cinemaId: number): MockCinema | undefined =>
     CINEMAS.find((cinema) => cinema.id === cinemaId);
   
   // Distance
   
   // The mean earth radius PostGIS uses for sphere distance, so this agrees with ST_Distance(...,
   // false) to the metre.
   const EARTH_RADIUS_M = 6_371_008.8;
   
   const radians = (degrees: number) => (degrees * Math.PI) / 180;
   
   // Haversine on a sphere, the model the server reports in. ST_Distance defaults to the
   // spheroid, which differs by about 0.3 percent, but matching the server matters more: ordering
   // and numbers must agree.
   export function distanceMetres(
     fromLat: number,
     fromLon: number,
     toLat: number,
     toLon: number,
   ): number {
     const dLat = radians(toLat - fromLat);
     const dLon = radians(toLon - fromLon);
   
     const a =
       Math.sin(dLat / 2) ** 2 +
       Math.cos(radians(fromLat)) * Math.cos(radians(toLat)) * Math.sin(dLon / 2) ** 2;
   
     return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(a)));
   }
   
   // Shapes
   
   export const toSummary = (cinema: MockCinema): Cinema => ({
     id: cinema.id,
     name: cinema.name,
     city: cinema.city,
     state: cinema.state,
          // Derived here, not added to all ten rows, because this file stands in for V18 and V22
          // together and V22's backfill derives country from state the same way.
     country: cinema.state === "England" || cinema.state === "Scotland" ? "GB" : "IN",
     latitude: cinema.latitude,
     longitude: cinema.longitude,
     currency: cinema.currency,
     screenCount: cinema.screens,
   });
   
   export const toDetail = (cinema: MockCinema): CinemaDetail => ({
     ...toSummary(cinema),
     address: cinema.address,
     timezone: cinema.timezone,
   });
   
   // Sorted by distance and sliced, as ORDER BY <-> LIMIT n does. Ten rows means no index to
   // stand in for.
      // Sorted and sliced like ORDER BY <-> LIMIT n. fromPriceMinor goes out null, as CinemaQuery
      // constructs it, because geography is all this layer knows. db.ts attaches the price, where
      // the mock's CinemaListService lives.
   export function nearest(lat: number, lon: number, limit: number): NearestCinema[] {
     return CINEMAS.map((cinema) => ({
       ...toSummary(cinema),
       distanceMetres: Math.round(
         distanceMetres(lat, lon, cinema.latitude, cinema.longitude),
       ),
       fromPriceMinor: null,
     }))
       .sort((a, b) => a.distanceMetres - b.distanceMetres)
       .slice(0, limit);
   }

   // Every cinema within a radius, nearest first: ST_DWithin plus the nearest list's ordering.
   // The filter uses the unrounded distance and rounding happens after, as on the server, so a
   // cinema at 10000.4m is not let into a 10km radius.
   export function within(lat: number, lon: number, metres: number): NearestCinema[] {
     return CINEMAS.map((cinema) => ({
       cinema,
       exact: distanceMetres(lat, lon, cinema.latitude, cinema.longitude),
     }))
       .filter(({ exact }) => exact <= metres)
       .sort((a, b) => a.exact - b.exact)
       .map(({ cinema, exact }) => ({
         ...toSummary(cinema),
         distanceMetres: Math.round(exact),
         fromPriceMinor: null,
       }));
   }

   // One row per city, grouped and averaged as CITIES does it. A plain mean equals
   // ST_Centroid(ST_Collect(points)). Grouped on state and city, since two cities can share a
   // name across states.
   export function cities(): CinemaCity[] {
     const groups = new Map<string, MockCinema[]>();

     for (const cinema of CINEMAS) {
       const key = `${cinema.state}|${cinema.city}`;
       const group = groups.get(key);
       if (group) group.push(cinema);
       else groups.set(key, [cinema]);
     }

     return [...groups.values()]
       .map((group) => ({
         country: toSummary(group[0]).country,
         state: group[0].state,
         city: group[0].city,
         cinemaCount: group.length,
         latitude: group.reduce((sum, c) => sum + c.latitude, 0) / group.length,
         longitude: group.reduce((sum, c) => sum + c.longitude, 0) / group.length,
       }))
       .sort(
         (a, b) =>
           a.country.localeCompare(b.country) || a.city.localeCompare(b.city),
       );
   }