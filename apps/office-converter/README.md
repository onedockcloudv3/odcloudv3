# Legacy Office conversion

Deploy this directory as a private Docker service on the same Render network and region as OneDock API. Use this directory as the build context, and use port 10000 and `/health`. Give the converter no application secrets or storage credentials. Set `OFFICE_CONVERTER_URL` on OneDock API to the private service's base URL, including `http://` and the port.

Drive preview sends an authenticated user's legacy file to the converter and opens the result in Office. The user can then create a separate editable copy. Inputs and converted packages are limited to 5 MB. Password-protected files can fail conversion. Formatting differences can occur.

The converter accepts one file at a time and cleans up temporary files after each request. Keep it off the public internet.
