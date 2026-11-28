# Admin guide: venues, map location and games

## Add or edit a venue (Admin -> Venues -> Add venue / pencil icon)
- **Base price per hour**: used for every sport that has no price of its own. Customers see only the lowest price (e.g. "₹500") on the venue cards.
- **Price per sport** (optional): give a sport its own hourly price.
- **Amenities**: tick what the venue really has. Only ticked ones appear on the venue page.
- **Description**: shown on the venue page next to the map.
- **Map location**: open the venue in Google Maps, copy the full link from the browser's address bar and paste it. Latitude/longitude are filled in
  automatically and a preview appears. (Short `maps.app.goo.gl` links cannot be read: open them in the browser first and copy the long link, or type
  latitude/longitude by hand.) Clear both fields to remove the pin.
- **Images**: the first image is the cover. Max 4 MB each (JPG/PNG/WebP).

## Games at a venue (Admin -> Venues -> game-controller icon)
Add a game with: title, sport, level, **Live now / Upcoming**, date, start/end time, **entry fee**, **winning prize**, **number of members**,
optional description and image. It appears on that venue's page under the matching tab. A player taps *Join game / Reserve spot*,
enters names and phone, and pays the entry fee (+ platform fee) with Razorpay. Spots are held for 10 minutes while paying.
- Editing a game: fee/prize changes apply to new players only; members cannot be set below the spots already booked.
- Removing a game is blocked while paid/held bookings exist: cancel (and refund) those bookings first.
- Games disappear from the site automatically once their end time has passed.
