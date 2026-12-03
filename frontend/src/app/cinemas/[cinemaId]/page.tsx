import { Suspense } from "react";

import { ShowtimesScreen } from "@/screens/ShowtimesScreen";

export default function Page() {
  /* ShowtimesScreen reads ?date= with useSearchParams, which Next requires to
     sit under a Suspense boundary. */
  return (
    <Suspense>
      <ShowtimesScreen />
    </Suspense>
  );
}
