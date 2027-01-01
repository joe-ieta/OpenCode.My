# location

## GET /api/location

Resolve the requested location or the server default location. Pass persist=true to register the directory as a Project; reading a location never creates or unarchives one.

Parameters:
- `persist?: "true" | "false"` Register the resolved directory as a Project when true. Resolving a Location never persists or unarchives a Project otherwise.

Returns: `Location.PublicInfo`

## POST /api/location/reload

Shut down and rebuild every loaded location. Pending permissions and forms are cancelled; running sessions continue with fresh services at the next step boundary. Emits location.shutdown for client recovery and responds once all replacement builds settle.

Returns: nothing

## Types

- `Location.PublicInfo`: `{ directory: string; project: { id, directory, canonical } }`
