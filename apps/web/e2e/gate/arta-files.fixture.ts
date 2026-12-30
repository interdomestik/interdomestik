// Small synthetic PNGs show the scene, the bumper and the disputed lamp.
const photo = (name: string, data: string) => ({
  name,
  mimeType: 'image/png',
  buffer: Buffer.from(data, 'base64'),
});
export const artaPhotos = [
  photo(
    'arta-photo-1-scene.png',
    'iVBORw0KGgoAAAANSUhEUgAAACQAAAAYCAIAAAAd2sgZAAAASElEQVR4nGNYc+Qi3RDDqGWjlo1aNowtUwjqpjoatWzUskFqWVBoFByhqZORV0ZGeEzEoxLZ/IGzDA2hGUG5ypFpGdURXS0DAHvWSDauw/HxAAAAAElFTkSuQmCC'
  ),
  photo(
    'arta-photo-2-bumper.png',
    'iVBORw0KGgoAAAANSUhEUgAAACQAAAAYCAIAAAAd2sgZAAAAU0lEQVR4nGNYc+Qi3RDDqGWjlo1aNowtUwjqpjoix7KcCcvJQ6OWDZhldE0g1LEsKDQKjtDUycgrIyM8JuJRiWz+wFmGhtCMoFzlyLSM6oiulgEAzl55fuO6ReMAAAAASUVORK5CYII='
  ),
  photo(
    'arta-photo-3-lamp.png',
    'iVBORw0KGgoAAAANSUhEUgAAACQAAAAYCAIAAAAd2sgZAAAAXklEQVR4nGNYc+Qi3RDDqGWjlo1aNowtUwjqpjqiuWWycmo/T7oCEZBBc8vgNgFJelgG99zwirPBYVlQaBQcoamTkVdGRnhMxKMS2fyBswwNoRlBucqRaRnVEV0tAwDFDU4WyH2aNQAAAABJRU5ErkJggg=='
  ),
];

// Separate one-page source documents with the two figures used in the case message.
const pdf = (name: string, data: string) => ({
  name,
  mimeType: 'application/pdf',
  buffer: Buffer.from(data, 'base64'),
});
export const artaFiles = [
  {
    request: 'Insurer assessment',
    file: pdf(
      'insurer-assessment.pdf',
      'JVBERi0xLjQKMSAwIG9iago8PCAvVHlwZSAvQ2F0YWxvZyAvUGFnZXMgMiAwIFIgPj4KZW5kb2JqCjIgMCBvYmoKPDwgL1R5cGUgL1BhZ2VzIC9LaWRzIFszIDAgUl0gL0NvdW50IDEgPj4KZW5kb2JqCjMgMCBvYmoKPDwgL1R5cGUgL1BhZ2UgL1BhcmVudCAyIDAgUiAvTWVkaWFCb3ggWzAgMCA2MTIgNzkyXSAvUmVzb3VyY2VzIDw8IC9Gb250IDw8IC9GMSA0IDAgUiA+PiA+PiAvQ29udGVudHMgNSAwIFIgPj4KZW5kb2JqCjQgMCBvYmoKPDwgL1R5cGUgL0ZvbnQgL1N1YnR5cGUgL1R5cGUxIC9CYXNlRm9udCAvSGVsdmV0aWNhID4+CmVuZG9iago1IDAgb2JqCjw8IC9MZW5ndGggMTcxID4+CnN0cmVhbQpCVCAvRjEgMTQgVGYgNTAgNzUwIFRkIChJbnN1cmVyIGFzc2Vzc21lbnQpIFRqIDAgLTI1IFRkIChQYXJ0czogNjAwIEVVUi4gTGFib3VyOiA4IGhvdXJzIGF0IDUwIEVVUi4pIFRqIDAgLTI1IFRkIChUb3RhbDogMSwwMDAgRVVSLiBQaG90byAzIGxhbXA6IGluY2x1c2lvbiB1bmNsZWFyLikgVGogRVQKZW5kc3RyZWFtCmVuZG9iagp4cmVmCjAgNgowMDAwMDAwMDAwIDY1NTM1IGYgCjAwMDAwMDAwMDkgMDAwMDAgbiAKMDAwMDAwMDA1OCAwMDAwMCBuIAowMDAwMDAwMTE1IDAwMDAwIG4gCjAwMDAwMDAyNDEgMDAwMDAgbiAKMDAwMDAwMDMxMSAwMDAwMCBuIAp0cmFpbGVyCjw8IC9TaXplIDYgL1Jvb3QgMSAwIFIgPj4Kc3RhcnR4cmVmCjUzMwolJUVPRgo='
    ),
  },
  {
    request: 'Repair estimate',
    file: pdf(
      'repair-estimate.pdf',
      'JVBERi0xLjQKMSAwIG9iago8PCAvVHlwZSAvQ2F0YWxvZyAvUGFnZXMgMiAwIFIgPj4KZW5kb2JqCjIgMCBvYmoKPDwgL1R5cGUgL1BhZ2VzIC9LaWRzIFszIDAgUl0gL0NvdW50IDEgPj4KZW5kb2JqCjMgMCBvYmoKPDwgL1R5cGUgL1BhZ2UgL1BhcmVudCAyIDAgUiAvTWVkaWFCb3ggWzAgMCA2MTIgNzkyXSAvUmVzb3VyY2VzIDw8IC9Gb250IDw8IC9GMSA0IDAgUiA+PiA+PiAvQ29udGVudHMgNSAwIFIgPj4KZW5kb2JqCjQgMCBvYmoKPDwgL1R5cGUgL0ZvbnQgL1N1YnR5cGUgL1R5cGUxIC9CYXNlRm9udCAvSGVsdmV0aWNhID4+CmVuZG9iago1IDAgb2JqCjw8IC9MZW5ndGggMTY5ID4+CnN0cmVhbQpCVCAvRjEgMTQgVGYgNTAgNzUwIFRkIChSZXBhaXIgZXN0aW1hdGUpIFRqIDAgLTI1IFRkIChQYXJ0czogNjAwIEVVUi4gTGFib3VyOiAxMiBob3VycyBhdCA1MCBFVVIuKSBUaiAwIC0yNSBUZCAoVG90YWw6IDEsMjAwIEVVUi4gUGhvdG8gMyBsYW1wOiBpbmNsdXNpb24gdW5jbGVhci4pIFRqIEVUCmVuZHN0cmVhbQplbmRvYmoKeHJlZgowIDYKMDAwMDAwMDAwMCA2NTUzNSBmIAowMDAwMDAwMDA5IDAwMDAwIG4gCjAwMDAwMDAwNTggMDAwMDAgbiAKMDAwMDAwMDExNSAwMDAwMCBuIAowMDAwMDAwMjQxIDAwMDAwIG4gCjAwMDAwMDAzMTEgMDAwMDAgbiAKdHJhaWxlcgo8PCAvU2l6ZSA2IC9Sb290IDEgMCBSID4+CnN0YXJ0eHJlZgo1MzEKJSVFT0YK'
    ),
  },
];
